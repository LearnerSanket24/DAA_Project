#include "rle.hpp"

#include <algorithm>
#include <stdexcept>
#include <vector>

namespace smartvault {

std::vector<uint8_t> rleCompressPayload(const std::vector<uint8_t>& input) {
    if (input.empty()) {
        return {};
    }

    std::vector<uint8_t> out;
    out.reserve(input.size());

    size_t i = 0;
    const size_t n = input.size();
    while (i < n) {
        // Count run of identical bytes starting at i
        size_t runLen = 1;
        while (i + runLen < n && runLen < 130 && input[i + runLen] == input[i]) {
            runLen++;
        }

        if (runLen >= 3) {
            // 128..255 encodes repeat of (control - 128) + 3 bytes (3..130)
            out.push_back(static_cast<uint8_t>(128 + (runLen - 3)));
            out.push_back(input[i]);
            i += runLen;
        } else {
            // Collect literal run up to 128 bytes, stopping before a run >= 3
            size_t litStart = i;
            size_t litLen = 0;
            while (i < n && litLen < 128) {
                size_t nextRun = 1;
                while (i + nextRun < n && nextRun < 3 && input[i + nextRun] == input[i]) {
                    nextRun++;
                }
                if (nextRun >= 3) {
                    break;
                }
                litLen++;
                i++;
            }
            out.push_back(static_cast<uint8_t>(litLen - 1));
            out.insert(out.end(), input.begin() + static_cast<std::ptrdiff_t>(litStart),
                       input.begin() + static_cast<std::ptrdiff_t>(litStart + litLen));
        }
    }

    return out;
}

std::vector<uint8_t> rleDecompressPayload(const uint8_t* payload,
                                          size_t payloadLen,
                                          uint64_t originalSize,
                                          uint64_t maxOutBytes) {
    if (originalSize > maxOutBytes) {
        throw std::runtime_error("RLE output exceeds safety limit");
    }
    if (originalSize == 0) {
        if (payloadLen != 0) {
            throw std::runtime_error("Malformed RLE stream: unexpected payload for empty output");
        }
        return {};
    }

    std::vector<uint8_t> out;
    out.reserve(static_cast<size_t>(originalSize));

    size_t pos = 0;
    while (pos < payloadLen) {
        uint8_t ctrl = payload[pos++];
        if (ctrl < 128) {
            size_t count = static_cast<size_t>(ctrl) + 1;
            if (pos + count > payloadLen) {
                throw std::runtime_error("Malformed RLE stream: truncated literal run");
            }
            if (out.size() + count > originalSize) {
                throw std::runtime_error("Malformed RLE stream: output exceeds declared size");
            }
            out.insert(out.end(), payload + pos, payload + pos + count);
            pos += count;
        } else {
            size_t count = static_cast<size_t>(ctrl - 128) + 3;
            if (pos >= payloadLen) {
                throw std::runtime_error("Malformed RLE stream: truncated repeat run");
            }
            if (out.size() + count > originalSize) {
                throw std::runtime_error("Malformed RLE stream: output exceeds declared size");
            }
            uint8_t val = payload[pos++];
            out.insert(out.end(), count, val);
        }
    }

    if (out.size() != originalSize) {
        throw std::runtime_error("Malformed RLE stream: decoded size mismatch");
    }
    return out;
}

} // namespace smartvault
