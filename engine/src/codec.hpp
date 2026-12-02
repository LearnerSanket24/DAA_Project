#pragma once

#include <cstddef>
#include <cstdint>
#include <stdexcept>
#include <string>
#include <vector>

namespace smartvault {

enum class CodecId : uint8_t {
    STORE = 0,
    HUFFMAN = 1,
    LZW = 2,
    RLE = 3
};

inline std::string codecToString(CodecId id) {
    switch (id) {
        case CodecId::STORE: return "STORE";
        case CodecId::HUFFMAN: return "HUFFMAN";
        case CodecId::LZW: return "LZW";
        case CodecId::RLE: return "RLE";
    }
    return "UNKNOWN";
}

inline CodecId stringToCodec(const std::string& s) {
    if (s == "store" || s == "STORE") return CodecId::STORE;
    if (s == "huffman" || s == "HUFFMAN") return CodecId::HUFFMAN;
    if (s == "lzw" || s == "LZW") return CodecId::LZW;
    if (s == "rle" || s == "RLE") return CodecId::RLE;
    throw std::invalid_argument("Unknown codec: " + s);
}

constexpr uint8_t CONTAINER_MAGIC[4] = {'S', 'V', 'L', 'T'};
constexpr uint8_t CONTAINER_VERSION = 1;
constexpr size_t CONTAINER_HEADER_SIZE = 20;
constexpr uint64_t DEFAULT_MAX_OUTPUT_BYTES = 128ULL * 1024ULL * 1024ULL; // 128 MiB bomb guard

inline uint32_t crc32(const uint8_t* data, size_t len) {
    uint32_t crc = 0xFFFFFFFFu;
    for (size_t i = 0; i < len; ++i) {
        crc ^= static_cast<uint32_t>(data[i]);
        for (int b = 0; b < 8; ++b) {
            uint32_t mask = -(crc & 1u);
            crc = (crc >> 1) ^ (0xEDB88320u & mask);
        }
    }
    return ~crc;
}

inline void appendU16LE(std::vector<uint8_t>& out, uint16_t v) {
    out.push_back(static_cast<uint8_t>(v & 0xFFu));
    out.push_back(static_cast<uint8_t>((v >> 8) & 0xFFu));
}

inline void appendU32LE(std::vector<uint8_t>& out, uint32_t v) {
    for (int i = 0; i < 4; ++i) {
        out.push_back(static_cast<uint8_t>((v >> (i * 8)) & 0xFFu));
    }
}

inline void appendU64LE(std::vector<uint8_t>& out, uint64_t v) {
    for (int i = 0; i < 8; ++i) {
        out.push_back(static_cast<uint8_t>((v >> (i * 8)) & 0xFFu));
    }
}

inline uint16_t readU16LE(const uint8_t* p) {
    return static_cast<uint16_t>(p[0]) | (static_cast<uint16_t>(p[1]) << 8);
}

inline uint32_t readU32LE(const uint8_t* p) {
    return static_cast<uint32_t>(p[0]) |
           (static_cast<uint32_t>(p[1]) << 8) |
           (static_cast<uint32_t>(p[2]) << 16) |
           (static_cast<uint32_t>(p[3]) << 24);
}

inline uint64_t readU64LE(const uint8_t* p) {
    uint64_t v = 0;
    for (int i = 0; i < 8; ++i) {
        v |= (static_cast<uint64_t>(p[i]) << (i * 8));
    }
    return v;
}

struct ContainerHeader {
    uint8_t version;
    CodecId codec;
    uint64_t originalSize;
    uint32_t originalCrc32;
};

inline std::vector<uint8_t> wrapContainer(CodecId codec,
                                          const std::vector<uint8_t>& original,
                                          const std::vector<uint8_t>& payload) {
    std::vector<uint8_t> out;
    out.reserve(CONTAINER_HEADER_SIZE + payload.size());
    out.push_back(CONTAINER_MAGIC[0]);
    out.push_back(CONTAINER_MAGIC[1]);
    out.push_back(CONTAINER_MAGIC[2]);
    out.push_back(CONTAINER_MAGIC[3]);
    out.push_back(CONTAINER_VERSION);
    out.push_back(static_cast<uint8_t>(codec));
    out.push_back(0);
    out.push_back(0);
    appendU64LE(out, static_cast<uint64_t>(original.size()));
    uint32_t crc = original.empty() ? 0u : crc32(original.data(), original.size());
    appendU32LE(out, crc);
    out.insert(out.end(), payload.begin(), payload.end());
    return out;
}

inline ContainerHeader parseContainerHeader(const std::vector<uint8_t>& data, uint64_t maxOutBytes) {
    if (data.size() < CONTAINER_HEADER_SIZE) {
        throw std::runtime_error("Invalid container: truncated header");
    }
    if (data[0] != CONTAINER_MAGIC[0] || data[1] != CONTAINER_MAGIC[1] ||
        data[2] != CONTAINER_MAGIC[2] || data[3] != CONTAINER_MAGIC[3]) {
        throw std::runtime_error("Invalid container: bad magic header");
    }
    if (data[4] != CONTAINER_VERSION) {
        throw std::runtime_error("Unsupported container format version");
    }
    uint8_t rawCodec = data[5];
    if (rawCodec > static_cast<uint8_t>(CodecId::RLE)) {
        throw std::runtime_error("Invalid container: unknown codec id");
    }
    uint64_t origSize = readU64LE(data.data() + 8);
    if (origSize > maxOutBytes) {
        throw std::runtime_error("Decompression rejected: declared output exceeds safety limit");
    }
    uint32_t origCrc = readU32LE(data.data() + 16);
    return ContainerHeader{data[4], static_cast<CodecId>(rawCodec), origSize, origCrc};
}

} // namespace smartvault
