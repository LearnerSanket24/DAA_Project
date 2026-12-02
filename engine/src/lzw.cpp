#include "lzw.hpp"

#include <array>
#include <stdexcept>
#include <string>
#include <unordered_map>
#include <vector>

namespace smartvault {

namespace {

constexpr uint16_t LZW_CLEAR_CODE = 256;
constexpr uint16_t LZW_FIRST_CODE = 257;
constexpr uint16_t LZW_MAX_DICT = 4096;

struct BitWriter {
    std::vector<uint8_t> bytes;
    uint32_t acc = 0;
    int bits = 0;

    void writeBits(uint16_t value, int width) {
        acc = (acc << width) | static_cast<uint32_t>(value);
        bits += width;
        while (bits >= 8) {
            bits -= 8;
            bytes.push_back(static_cast<uint8_t>((acc >> bits) & 0xFFu));
        }
    }

    void flush() {
        if (bits > 0) {
            bytes.push_back(static_cast<uint8_t>((acc << (8 - bits)) & 0xFFu));
            acc = 0;
            bits = 0;
        }
    }
};

struct BitReader {
    const uint8_t* data;
    size_t len;
    size_t pos = 0;
    uint32_t acc = 0;
    int bits = 0;

    bool readBits(int width, uint16_t& out) {
        while (bits < width) {
            if (pos >= len) {
                return false;
            }
            acc = (acc << 8) | static_cast<uint32_t>(data[pos++]);
            bits += 8;
        }
        bits -= width;
        out = static_cast<uint16_t>((acc >> bits) & ((1u << width) - 1u));
        return true;
    }
};

inline uint32_t packKey(uint16_t prefix, uint8_t ch) {
    return (static_cast<uint32_t>(prefix) << 8) | static_cast<uint32_t>(ch);
}

} // namespace

std::vector<uint8_t> lzwCompressPayload(const std::vector<uint8_t>& input) {
    if (input.empty()) {
        return {};
    }

    std::unordered_map<uint32_t, uint16_t> dict;
    dict.reserve(4096);

    BitWriter writer;
    writer.bytes.reserve(input.size());

    uint16_t nextCode = LZW_FIRST_CODE;
    int bitWidth = 9;

    uint16_t current = input[0];

    for (size_t i = 1; i < input.size(); ++i) {
        uint8_t c = input[i];
        uint32_t key = packKey(current, c);
        auto it = dict.find(key);
        if (it != dict.end()) {
            current = it->second;
        } else {
            writer.writeBits(current, bitWidth);

            if (nextCode < LZW_MAX_DICT) {
                dict.emplace(key, nextCode);
                nextCode++;
                if (nextCode == 512 && bitWidth == 9) bitWidth = 10;
                else if (nextCode == 1024 && bitWidth == 10) bitWidth = 11;
                else if (nextCode == 2048 && bitWidth == 11) bitWidth = 12;
            } else {
                writer.writeBits(LZW_CLEAR_CODE, bitWidth);
                dict.clear();
                nextCode = LZW_FIRST_CODE;
                bitWidth = 9;
            }
            current = c;
        }
    }

    writer.writeBits(current, bitWidth);
    writer.flush();
    return writer.bytes;
}

std::vector<uint8_t> lzwDecompressPayload(const uint8_t* payload,
                                          size_t payloadLen,
                                          uint64_t originalSize,
                                          uint64_t maxOutBytes) {
    if (originalSize > maxOutBytes) {
        throw std::runtime_error("LZW output exceeds safety limit");
    }
    if (originalSize == 0) {
        if (payloadLen != 0) {
            throw std::runtime_error("Malformed LZW stream: unexpected payload for empty output");
        }
        return {};
    }
    if (payloadLen == 0) {
        throw std::runtime_error("Malformed LZW stream: empty payload");
    }

    struct DictEntry {
        int16_t prefix; // -1 for single byte
        uint8_t byte;
    };

    std::vector<DictEntry> dict(LZW_MAX_DICT);
    auto resetDict = [&](uint16_t& nextCode, int& bitWidth) {
        for (uint16_t i = 0; i < 256; ++i) {
            dict[i] = DictEntry{-1, static_cast<uint8_t>(i)};
        }
        nextCode = LZW_FIRST_CODE;
        bitWidth = 9;
    };

    uint16_t nextCode = LZW_FIRST_CODE;
    int bitWidth = 9;
    resetDict(nextCode, bitWidth);

    BitReader reader{payload, payloadLen};
    std::vector<uint8_t> out;
    out.reserve(static_cast<size_t>(originalSize));
    std::vector<uint8_t> stack;
    stack.reserve(256);

    auto emitEntry = [&](uint16_t code, uint8_t& firstByte) {
        stack.clear();
        int cur = static_cast<int>(code);
        size_t guard = 0;
        while (cur >= 0) {
            if (cur >= LZW_MAX_DICT || ++guard > LZW_MAX_DICT) {
                throw std::runtime_error("Malformed LZW stream: dictionary cycle");
            }
            stack.push_back(dict[cur].byte);
            cur = dict[cur].prefix;
        }
        firstByte = stack.back();
        if (out.size() + stack.size() > originalSize) {
            throw std::runtime_error("Malformed LZW stream: output exceeds declared size");
        }
        for (auto it = stack.rbegin(); it != stack.rend(); ++it) {
            out.push_back(*it);
        }
    };

    uint16_t prevCode = 0;
    bool hasPrev = false;

    while (out.size() < originalSize) {
        uint16_t code = 0;
        if (!reader.readBits(bitWidth, code)) {
            throw std::runtime_error("Malformed LZW stream: truncated bitstream");
        }
        if (code == LZW_CLEAR_CODE) {
            resetDict(nextCode, bitWidth);
            hasPrev = false;
            continue;
        }
        if (!hasPrev) {
            if (code >= 256) {
                throw std::runtime_error("Malformed LZW stream: invalid initial code");
            }
            out.push_back(static_cast<uint8_t>(code));
            prevCode = code;
            hasPrev = true;
            continue;
        }

        uint8_t firstByte = 0;
        if (code < nextCode) {
            emitEntry(code, firstByte);
        } else if (code == nextCode) {
            // KwKwK case: entry is prevCode + firstByte(prevCode)
            stack.clear();
            int cur = static_cast<int>(prevCode);
            size_t guard = 0;
            while (cur >= 0) {
                if (cur >= LZW_MAX_DICT || ++guard > LZW_MAX_DICT) {
                    throw std::runtime_error("Malformed LZW stream: dictionary cycle");
                }
                stack.push_back(dict[cur].byte);
                cur = dict[cur].prefix;
            }
            firstByte = stack.back();
            if (out.size() + stack.size() + 1 > originalSize) {
                throw std::runtime_error("Malformed LZW stream: output exceeds declared size");
            }
            for (auto it = stack.rbegin(); it != stack.rend(); ++it) {
                out.push_back(*it);
            }
            out.push_back(firstByte);
        } else {
            throw std::runtime_error("Malformed LZW stream: out-of-range code");
        }

        if (nextCode < LZW_MAX_DICT) {
            dict[nextCode] = DictEntry{static_cast<int16_t>(prevCode), firstByte};
            nextCode++;
            if (nextCode == 511 && bitWidth == 9) bitWidth = 10;
            else if (nextCode == 1023 && bitWidth == 10) bitWidth = 11;
            else if (nextCode == 2047 && bitWidth == 11) bitWidth = 12;
        }
        prevCode = code;
    }

    return out;
}

} // namespace smartvault
