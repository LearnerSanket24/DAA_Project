#include "huffman.hpp"
#include "codec.hpp"

#include <algorithm>
#include <array>
#include <memory>
#include <queue>
#include <stdexcept>
#include <vector>

namespace smartvault {

namespace {

struct HuffNode {
    uint64_t freq;
    uint16_t minSymbol;
    int symbol; // 0..255 for leaf, -1 for internal
    int left;
    int right;
};

struct MinHeapCmp {
    const std::vector<HuffNode>& nodes;
    bool operator()(int a, int b) const {
        if (nodes[a].freq != nodes[b].freq) {
            return nodes[a].freq > nodes[b].freq;
        }
        return nodes[a].minSymbol > nodes[b].minSymbol;
    }
};

void collectCodeLengths(const std::vector<HuffNode>& nodes,
                        int idx,
                        uint8_t depth,
                        std::array<uint8_t, 256>& lengths) {
    const HuffNode& node = nodes[idx];
    if (node.symbol >= 0) {
        lengths[static_cast<size_t>(node.symbol)] = (depth == 0) ? 1 : depth;
        return;
    }
    if (node.left >= 0) {
        collectCodeLengths(nodes, node.left, static_cast<uint8_t>(depth + 1), lengths);
    }
    if (node.right >= 0) {
        collectCodeLengths(nodes, node.right, static_cast<uint8_t>(depth + 1), lengths);
    }
}

struct SymbolLen {
    uint8_t symbol;
    uint8_t length;
};

} // namespace

std::vector<uint8_t> huffmanCompressPayload(const std::vector<uint8_t>& input) {
    if (input.empty()) {
        return {};
    }

    std::array<uint64_t, 256> freq{};
    for (uint8_t b : input) {
        freq[b]++;
    }

    std::vector<HuffNode> nodes;
    nodes.reserve(512);

    MinHeapCmp cmp{nodes};
    std::priority_queue<int, std::vector<int>, MinHeapCmp> pq(cmp);

    for (int sym = 0; sym < 256; ++sym) {
        if (freq[static_cast<size_t>(sym)] > 0) {
            int id = static_cast<int>(nodes.size());
            nodes.push_back(HuffNode{
                freq[static_cast<size_t>(sym)],
                static_cast<uint16_t>(sym),
                sym,
                -1,
                -1
            });
            pq.push(id);
        }
    }

    while (pq.size() > 1) {
        int a = pq.top();
        pq.pop();
        int b = pq.top();
        pq.pop();
        int parentId = static_cast<int>(nodes.size());
        nodes.push_back(HuffNode{
            nodes[a].freq + nodes[b].freq,
            std::min(nodes[a].minSymbol, nodes[b].minSymbol),
            -1,
            a,
            b
        });
        pq.push(parentId);
    }

    int root = pq.top();
    std::array<uint8_t, 256> lengths{};
    collectCodeLengths(nodes, root, 0, lengths);

    std::vector<SymbolLen> entries;
    entries.reserve(256);
    for (int sym = 0; sym < 256; ++sym) {
        if (lengths[static_cast<size_t>(sym)] > 0) {
            if (lengths[static_cast<size_t>(sym)] > 63) {
                throw std::runtime_error("Huffman code length exceeded 63 bits");
            }
            entries.push_back(SymbolLen{
                static_cast<uint8_t>(sym),
                lengths[static_cast<size_t>(sym)]
            });
        }
    }

    // Canonical order: length ascending, then symbol ascending
    std::sort(entries.begin(), entries.end(), [](const SymbolLen& a, const SymbolLen& b) {
        if (a.length != b.length) return a.length < b.length;
        return a.symbol < b.symbol;
    });

    std::array<uint64_t, 256> canonicalCodes{};
    uint64_t code = 0;
    uint8_t prevLen = 0;
    for (const auto& entry : entries) {
        if (entry.length > prevLen) {
            code <<= (entry.length - prevLen);
            prevLen = entry.length;
        }
        canonicalCodes[entry.symbol] = code;
        code++;
    }

    std::vector<uint8_t> out;
    out.reserve(2 + entries.size() * 2 + input.size());
    appendU16LE(out, static_cast<uint16_t>(entries.size()));
    for (const auto& entry : entries) {
        out.push_back(entry.symbol);
        out.push_back(entry.length);
    }

    uint64_t bitBuf = 0;
    int bitCount = 0;
    for (uint8_t b : input) {
        uint8_t len = lengths[b];
        uint64_t c = canonicalCodes[b];
        for (int i = static_cast<int>(len) - 1; i >= 0; --i) {
            bitBuf = (bitBuf << 1) | ((c >> i) & 1ULL);
            bitCount++;
            if (bitCount == 8) {
                out.push_back(static_cast<uint8_t>(bitBuf & 0xFFu));
                bitBuf = 0;
                bitCount = 0;
            }
        }
    }
    if (bitCount > 0) {
        bitBuf <<= (8 - bitCount);
        out.push_back(static_cast<uint8_t>(bitBuf & 0xFFu));
    }

    return out;
}

std::vector<uint8_t> huffmanDecompressPayload(const uint8_t* payload,
                                              size_t payloadLen,
                                              uint64_t originalSize,
                                              uint64_t maxOutBytes) {
    if (originalSize > maxOutBytes) {
        throw std::runtime_error("Huffman output exceeds safety limit");
    }
    if (originalSize == 0) {
        if (payloadLen != 0) {
            throw std::runtime_error("Malformed Huffman stream: unexpected payload for empty output");
        }
        return {};
    }
    if (payloadLen < 2) {
        throw std::runtime_error("Malformed Huffman stream: missing codebook header");
    }

    uint16_t k = readU16LE(payload);
    if (k == 0 || k > 256) {
        throw std::runtime_error("Malformed Huffman stream: invalid symbol count");
    }
    size_t headerBytes = 2 + static_cast<size_t>(k) * 2;
    if (payloadLen < headerBytes) {
        throw std::runtime_error("Malformed Huffman stream: truncated codebook");
    }

    std::vector<SymbolLen> entries;
    entries.reserve(k);
    std::array<bool, 256> seen{};
    uint8_t maxLen = 0;
    uint8_t prevLen = 0;

    for (uint16_t i = 0; i < k; ++i) {
        uint8_t sym = payload[2 + i * 2];
        uint8_t len = payload[2 + i * 2 + 1];
        if (len == 0 || len > 63) {
            throw std::runtime_error("Malformed Huffman stream: invalid code length");
        }
        if (seen[sym]) {
            throw std::runtime_error("Malformed Huffman stream: duplicate symbol");
        }
        if (len < prevLen) {
            throw std::runtime_error("Malformed Huffman stream: non-canonical order");
        }
        seen[sym] = true;
        prevLen = len;
        if (len > maxLen) maxLen = len;
        entries.push_back(SymbolLen{sym, len});
    }

    // Build canonical decode lookup tables by bit length (1..maxLen)
    std::array<uint64_t, 64> countByLen{};
    for (const auto& e : entries) {
        countByLen[e.length]++;
    }

    // Kraft inequality validation to prevent corrupted/incomplete trees
    uint64_t leftSpace = 1;
    for (uint8_t len = 1; len <= maxLen; ++len) {
        leftSpace <<= 1;
        if (leftSpace < countByLen[len]) {
            throw std::runtime_error("Malformed Huffman stream: over-subscribed prefix tree");
        }
        leftSpace -= countByLen[len];
    }

    std::array<uint64_t, 64> firstCode{};
    std::array<size_t, 64> firstIdx{};
    uint64_t code = 0;
    size_t idx = 0;
    for (uint8_t len = 1; len <= maxLen; ++len) {
        firstCode[len] = code;
        firstIdx[len] = idx;
        code = (code + countByLen[len]) << 1;
        idx += static_cast<size_t>(countByLen[len]);
    }

    std::vector<uint8_t> out;
    out.reserve(static_cast<size_t>(originalSize));

    size_t bytePos = headerBytes;
    int bitPos = 0; // 0..7 MSB first
    while (out.size() < originalSize) {
        uint64_t curCode = 0;
        bool matched = false;
        for (uint8_t len = 1; len <= maxLen; ++len) {
            if (bytePos >= payloadLen) {
                throw std::runtime_error("Malformed Huffman stream: unexpected end of bitstream");
            }
            uint8_t bit = (payload[bytePos] >> (7 - bitPos)) & 1u;
            bitPos++;
            if (bitPos == 8) {
                bitPos = 0;
                bytePos++;
            }
            curCode = (curCode << 1) | bit;
            if (countByLen[len] > 0 &&
                curCode >= firstCode[len] &&
                curCode - firstCode[len] < countByLen[len]) {
                size_t symIdx = firstIdx[len] + static_cast<size_t>(curCode - firstCode[len]);
                out.push_back(entries[symIdx].symbol);
                matched = true;
                break;
            }
        }
        if (!matched) {
            throw std::runtime_error("Malformed Huffman stream: invalid prefix code");
        }
    }

    return out;
}

} // namespace smartvault
