#include "../src/codec.hpp"
#include "../src/huffman.hpp"
#include "../src/lzw.hpp"
#include "../src/rle.hpp"

#include <cassert>
#include <cstdint>
#include <iostream>
#include <random>
#include <stdexcept>
#include <string>
#include <vector>

using namespace smartvault;

namespace {

void testRoundTripAll(const std::string& label, const std::vector<uint8_t>& input) {
    // Huffman
    {
        auto payload = huffmanCompressPayload(input);
        auto container = wrapContainer(CodecId::HUFFMAN, input, payload);
        auto hdr = parseContainerHeader(container, DEFAULT_MAX_OUTPUT_BYTES);
        assert(hdr.codec == CodecId::HUFFMAN);
        assert(hdr.originalSize == input.size());
        auto dec = huffmanDecompressPayload(
            container.data() + CONTAINER_HEADER_SIZE,
            container.size() - CONTAINER_HEADER_SIZE,
            hdr.originalSize,
            DEFAULT_MAX_OUTPUT_BYTES);
        assert(dec == input);
    }

    // LZW
    {
        auto payload = lzwCompressPayload(input);
        auto container = wrapContainer(CodecId::LZW, input, payload);
        auto hdr = parseContainerHeader(container, DEFAULT_MAX_OUTPUT_BYTES);
        assert(hdr.codec == CodecId::LZW);
        assert(hdr.originalSize == input.size());
        auto dec = lzwDecompressPayload(
            container.data() + CONTAINER_HEADER_SIZE,
            container.size() - CONTAINER_HEADER_SIZE,
            hdr.originalSize,
            DEFAULT_MAX_OUTPUT_BYTES);
        assert(dec == input);
    }

    // RLE
    {
        auto payload = rleCompressPayload(input);
        auto container = wrapContainer(CodecId::RLE, input, payload);
        auto hdr = parseContainerHeader(container, DEFAULT_MAX_OUTPUT_BYTES);
        assert(hdr.codec == CodecId::RLE);
        assert(hdr.originalSize == input.size());
        auto dec = rleDecompressPayload(
            container.data() + CONTAINER_HEADER_SIZE,
            container.size() - CONTAINER_HEADER_SIZE,
            hdr.originalSize,
            DEFAULT_MAX_OUTPUT_BYTES);
        assert(dec == input);
    }

    std::cout << "[PASS] Round-trip all codecs: " << label << " (" << input.size() << " bytes)\n";
}

void testMalformedGuards() {
    bool caught = false;
    try {
        std::vector<uint8_t> badMagic = {'B', 'A', 'D', '!', 1, 1, 0, 0, 0,0,0,0,0,0,0,0, 0,0,0,0};
        parseContainerHeader(badMagic, DEFAULT_MAX_OUTPUT_BYTES);
    } catch (const std::runtime_error&) {
        caught = true;
    }
    assert(caught);

    // Bomb guard: declared size > maxOutBytes
    caught = false;
    try {
        std::vector<uint8_t> bomb = {'S', 'V', 'L', 'T', 1, 1, 0, 0,
                                     0xFF, 0xFF, 0xFF, 0x7F, 0, 0, 0, 0,
                                     0, 0, 0, 0};
        parseContainerHeader(bomb, 1024 * 1024);
    } catch (const std::runtime_error&) {
        caught = true;
    }
    assert(caught);

    // Truncated Huffman payload
    caught = false;
    try {
        std::vector<uint8_t> badHuff = {1, 0, 65, 1}; // 1 symbol, missing bitstream
        huffmanDecompressPayload(badHuff.data(), badHuff.size(), 10, DEFAULT_MAX_OUTPUT_BYTES);
    } catch (const std::runtime_error&) {
        caught = true;
    }
    assert(caught);

    std::cout << "[PASS] Malformed container & bomb guards\n";
}

} // namespace

int main() {
    testRoundTripAll("empty", {});
    testRoundTripAll("single-byte", {42});
    testRoundTripAll("single-symbol-repeat", std::vector<uint8_t>(5000, 'A'));

    // Text / CSV-like repetitive payload
    std::string csv = "id,name,role,score\n";
    std::vector<uint8_t> csvBytes;
    for (int i = 0; i < 300; ++i) {
        std::string row = std::to_string(i) + ",alice_smith,student,98.5\n";
        csvBytes.insert(csvBytes.end(), row.begin(), row.end());
    }
    testRoundTripAll("csv-300-rows", csvBytes);

    // Binary sequence with all 256 byte values
    std::vector<uint8_t> allBytes;
    for (int r = 0; r < 20; ++r) {
        for (int b = 0; b < 256; ++b) {
            allBytes.push_back(static_cast<uint8_t>(b));
        }
    }
    testRoundTripAll("all-256-bytes-x20", allBytes);

    // Pseudo-random incompressible bytes (16 KiB)
    std::mt19937 rng(1337);
    std::vector<uint8_t> randomBytes(16384);
    for (auto& b : randomBytes) {
        b = static_cast<uint8_t>(rng() & 0xFFu);
    }
    testRoundTripAll("random-16KiB", randomBytes);

    // Large repetitive text (> 4096 LZW dict entries to exercise CLEAR_CODE)
    std::vector<uint8_t> bigText;
    bigText.reserve(60000);
    for (int i = 0; i < 6000; ++i) {
        std::string s = "entry_" + std::to_string(i % 997) + "_payload_";
        bigText.insert(bigText.end(), s.begin(), s.end());
    }
    testRoundTripAll("large-lzw-dict-reset", bigText);

    testMalformedGuards();
    std::cout << "All C++17 engine tests passed.\n";
    return 0;
}
