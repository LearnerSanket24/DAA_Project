#include "codec.hpp"
#include "huffman.hpp"
#include "lzw.hpp"
#include "rle.hpp"

#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdint>
#include <fstream>
#include <iomanip>
#include <iostream>
#include <sstream>
#include <stdexcept>
#include <string>
#include <vector>

using namespace smartvault;

namespace {

std::vector<uint8_t> readFileBytes(const std::string& path) {
    std::ifstream in(path, std::ios::binary | std::ios::ate);
    if (!in) {
        throw std::runtime_error("Cannot open input file: " + path);
    }
    std::streamsize size = in.tellg();
    if (size < 0) {
        throw std::runtime_error("Failed to determine input file size: " + path);
    }
    in.seekg(0, std::ios::beg);
    std::vector<uint8_t> buf(static_cast<size_t>(size));
    if (size > 0 && !in.read(reinterpret_cast<char*>(buf.data()), size)) {
        throw std::runtime_error("Failed to read input file: " + path);
    }
    return buf;
}

void writeFileBytes(const std::string& path, const std::vector<uint8_t>& data) {
    std::ofstream out(path, std::ios::binary | std::ios::trunc);
    if (!out) {
        throw std::runtime_error("Cannot open output file: " + path);
    }
    if (!data.empty()) {
        out.write(reinterpret_cast<const char*>(data.data()), static_cast<std::streamsize>(data.size()));
        if (!out) {
            throw std::runtime_error("Failed to write output file: " + path);
        }
    }
}

struct CandidateResult {
    CodecId codec;
    std::vector<uint8_t> encoded;
    double durationMs = 0.0;
    bool roundTripValid = false;
    std::string error;
};

std::vector<uint8_t> encodeWithCodec(CodecId codec, const std::vector<uint8_t>& input) {
    if (codec == CodecId::STORE) {
        return input;
    }
    std::vector<uint8_t> payload;
    switch (codec) {
        case CodecId::HUFFMAN:
            payload = huffmanCompressPayload(input);
            break;
        case CodecId::LZW:
            payload = lzwCompressPayload(input);
            break;
        case CodecId::RLE:
            payload = rleCompressPayload(input);
            break;
        case CodecId::STORE:
            return input;
    }
    return wrapContainer(codec, input, payload);
}

std::vector<uint8_t> decodeBytes(const std::vector<uint8_t>& input,
                                 bool forceStore,
                                 uint64_t maxOutBytes,
                                 CodecId* outCodec = nullptr) {
    if (forceStore) {
        if (input.size() > maxOutBytes) {
            throw std::runtime_error("STORE output exceeds safety limit");
        }
        if (outCodec) *outCodec = CodecId::STORE;
        return input;
    }
    ContainerHeader hdr = parseContainerHeader(input, maxOutBytes);
    if (outCodec) *outCodec = hdr.codec;
    const uint8_t* payload = input.data() + CONTAINER_HEADER_SIZE;
    size_t payloadLen = input.size() - CONTAINER_HEADER_SIZE;

    std::vector<uint8_t> decoded;
    switch (hdr.codec) {
        case CodecId::STORE:
            if (payloadLen != hdr.originalSize) {
                throw std::runtime_error("Malformed STORE container: size mismatch");
            }
            decoded.assign(payload, payload + payloadLen);
            break;
        case CodecId::HUFFMAN:
            decoded = huffmanDecompressPayload(payload, payloadLen, hdr.originalSize, maxOutBytes);
            break;
        case CodecId::LZW:
            decoded = lzwDecompressPayload(payload, payloadLen, hdr.originalSize, maxOutBytes);
            break;
        case CodecId::RLE:
            decoded = rleDecompressPayload(payload, payloadLen, hdr.originalSize, maxOutBytes);
            break;
    }

    if (decoded.size() != hdr.originalSize) {
        throw std::runtime_error("Decoded byte length mismatch");
    }
    uint32_t actualCrc = decoded.empty() ? 0u : crc32(decoded.data(), decoded.size());
    if (actualCrc != hdr.originalCrc32) {
        throw std::runtime_error("Decoded CRC32 checksum mismatch");
    }
    return decoded;
}

CandidateResult runCandidate(CodecId codec,
                             const std::vector<uint8_t>& input,
                             uint64_t maxOutBytes) {
    CandidateResult res;
    res.codec = codec;
    auto t0 = std::chrono::steady_clock::now();
    try {
        res.encoded = encodeWithCodec(codec, input);
        if (codec == CodecId::STORE) {
            res.roundTripValid = (res.encoded == input);
        } else {
            auto restored = decodeBytes(res.encoded, false, maxOutBytes);
            res.roundTripValid = (restored.size() == input.size() && restored == input);
        }
    } catch (const std::exception& ex) {
        res.roundTripValid = false;
        res.error = ex.what();
    }
    auto t1 = std::chrono::steady_clock::now();
    res.durationMs = std::chrono::duration<double, std::milli>(t1 - t0).count();
    return res;
}

std::string jsonEscape(const std::string& s) {
    std::ostringstream oss;
    for (char c : s) {
        switch (c) {
            case '"': oss << "\\\""; break;
            case '\\': oss << "\\\\"; break;
            case '\n': oss << "\\n"; break;
            case '\r': oss << "\\r"; break;
            case '\t': oss << "\\t"; break;
            default:
                if (static_cast<unsigned char>(c) < 0x20) {
                    oss << "\\u" << std::hex << std::setw(4) << std::setfill('0')
                        << static_cast<int>(static_cast<unsigned char>(c)) << std::dec;
                } else {
                    oss << c;
                }
        }
    }
    return oss.str();
}

std::string getArg(int argc, char** argv, const std::string& flag, const std::string& def = "") {
    for (int i = 2; i < argc - 1; ++i) {
        if (std::string(argv[i]) == flag) {
            return std::string(argv[i + 1]);
        }
    }
    return def;
}

int cmdCompress(int argc, char** argv) {
    std::string codecArg = getArg(argc, argv, "--codec", "auto");
    std::string inPath = getArg(argc, argv, "--in");
    std::string outPath = getArg(argc, argv, "--out");
    std::string maxOutStr = getArg(argc, argv, "--max-out");
    uint64_t maxOutBytes = maxOutStr.empty() ? DEFAULT_MAX_OUTPUT_BYTES : std::stoull(maxOutStr);

    if (inPath.empty() || outPath.empty()) {
        throw std::invalid_argument("compress requires --in and --out");
    }

    auto input = readFileBytes(inPath);
    if (input.size() > maxOutBytes) {
        throw std::runtime_error("Input exceeds max output limit");
    }

    if (codecArg == "auto") {
        // Deterministic tie-breaker order: HUFFMAN, LZW, RLE; STORE wins on tie with originalSize
        const std::array<CodecId, 3> codecs = {CodecId::HUFFMAN, CodecId::LZW, CodecId::RLE};
        std::vector<CandidateResult> candidates;
        candidates.reserve(4);
        for (CodecId c : codecs) {
            candidates.push_back(runCandidate(c, input, maxOutBytes));
        }
        candidates.push_back(runCandidate(CodecId::STORE, input, maxOutBytes));

        const CandidateResult* best = &candidates.back(); // STORE baseline
        for (size_t i = 0; i < 3; ++i) {
            const auto& cand = candidates[i];
            if (!cand.roundTripValid) continue;
            if (cand.encoded.size() < best->encoded.size()) {
                best = &cand;
            }
        }

        writeFileBytes(outPath, best->encoded);

        double totalMs = 0.0;
        for (const auto& c : candidates) totalMs += c.durationMs;

        std::cout << std::fixed << std::setprecision(4)
                  << "{"
                  << "\"status\":\"ok\","
                  << "\"selectedCodec\":\"" << codecToString(best->codec) << "\","
                  << "\"originalBytes\":" << input.size() << ","
                  << "\"storedBytes\":" << best->encoded.size() << ","
                  << "\"formatVersion\":" << static_cast<int>(CONTAINER_VERSION) << ","
                  << "\"durationMs\":" << totalMs << ","
                  << "\"candidates\":[";
        for (size_t i = 0; i < candidates.size(); ++i) {
            const auto& c = candidates[i];
            if (i > 0) std::cout << ",";
            std::cout << "{"
                      << "\"codec\":\"" << codecToString(c.codec) << "\","
                      << "\"storedBytes\":" << c.encoded.size() << ","
                      << "\"durationMs\":" << c.durationMs << ","
                      << "\"roundTripValid\":" << (c.roundTripValid ? "true" : "false")
                      << "}";
        }
        std::cout << "]}\n";
        return 0;
    }

    CodecId codec = stringToCodec(codecArg);
    auto t0 = std::chrono::steady_clock::now();
    std::vector<uint8_t> encoded = encodeWithCodec(codec, input);
    if (codec != CodecId::STORE) {
        auto restored = decodeBytes(encoded, false, maxOutBytes);
        if (restored != input) {
            throw std::runtime_error("Round-trip validation failed after compression");
        }
    }
    writeFileBytes(outPath, encoded);
    auto t1 = std::chrono::steady_clock::now();
    double ms = std::chrono::duration<double, std::milli>(t1 - t0).count();

    std::cout << std::fixed << std::setprecision(4)
              << "{"
              << "\"status\":\"ok\","
              << "\"selectedCodec\":\"" << codecToString(codec) << "\","
              << "\"originalBytes\":" << input.size() << ","
              << "\"storedBytes\":" << encoded.size() << ","
              << "\"formatVersion\":" << static_cast<int>(CONTAINER_VERSION) << ","
              << "\"durationMs\":" << ms
              << "}\n";
    return 0;
}

int cmdDecompress(int argc, char** argv) {
    std::string codecArg = getArg(argc, argv, "--codec", "auto");
    std::string inPath = getArg(argc, argv, "--in");
    std::string outPath = getArg(argc, argv, "--out");
    std::string maxOutStr = getArg(argc, argv, "--max-out");
    uint64_t maxOutBytes = maxOutStr.empty() ? DEFAULT_MAX_OUTPUT_BYTES : std::stoull(maxOutStr);

    if (inPath.empty() || outPath.empty()) {
        throw std::invalid_argument("decompress requires --in and --out");
    }

    auto input = readFileBytes(inPath);
    auto t0 = std::chrono::steady_clock::now();
    bool forceStore = (codecArg == "store" || codecArg == "STORE");
    CodecId usedCodec = CodecId::STORE;
    auto decoded = decodeBytes(input, forceStore, maxOutBytes, &usedCodec);
    writeFileBytes(outPath, decoded);
    auto t1 = std::chrono::steady_clock::now();
    double ms = std::chrono::duration<double, std::milli>(t1 - t0).count();

    std::cout << std::fixed << std::setprecision(4)
              << "{"
              << "\"status\":\"ok\","
              << "\"codec\":\"" << codecToString(usedCodec) << "\","
              << "\"storedBytes\":" << input.size() << ","
              << "\"originalBytes\":" << decoded.size() << ","
              << "\"durationMs\":" << ms
              << "}\n";
    return 0;
}

int cmdAnalyze(int argc, char** argv) {
    std::string inPath = getArg(argc, argv, "--in");
    if (inPath.empty()) {
        throw std::invalid_argument("analyze requires --in");
    }
    auto t0 = std::chrono::steady_clock::now();
    auto input = readFileBytes(inPath);
    std::array<uint64_t, 256> freq{};
    for (uint8_t b : input) freq[b]++;

    size_t distinct = 0;
    double entropy = 0.0;
    const double n = static_cast<double>(input.size());

    struct SymFreq { uint8_t sym; uint64_t count; };
    std::vector<SymFreq> top;
    top.reserve(256);

    for (int i = 0; i < 256; ++i) {
        uint64_t c = freq[static_cast<size_t>(i)];
        if (c > 0) {
            distinct++;
            double p = static_cast<double>(c) / n;
            entropy -= p * std::log2(p);
            top.push_back(SymFreq{static_cast<uint8_t>(i), c});
        }
    }
    std::sort(top.begin(), top.end(), [](const SymFreq& a, const SymFreq& b) {
        if (a.count != b.count) return a.count > b.count;
        return a.sym < b.sym;
    });

    size_t maxRuns = 0;
    if (!input.empty()) {
        size_t curRun = 1;
        for (size_t i = 1; i < input.size(); ++i) {
            if (input[i] == input[i - 1]) {
                curRun++;
            } else {
                if (curRun >= 3) maxRuns++;
                curRun = 1;
            }
        }
        if (curRun >= 3) maxRuns++;
    }

    auto t1 = std::chrono::steady_clock::now();
    double ms = std::chrono::duration<double, std::milli>(t1 - t0).count();

    std::cout << std::fixed << std::setprecision(4)
              << "{"
              << "\"status\":\"ok\","
              << "\"sizeBytes\":" << input.size() << ","
              << "\"distinctSymbols\":" << distinct << ","
              << "\"shannonEntropy\":" << entropy << ","
              << "\"repeatRuns\":" << maxRuns << ","
              << "\"durationMs\":" << ms << ","
              << "\"topFrequencies\":[";
    size_t limit = std::min<size_t>(top.size(), 16);
    for (size_t i = 0; i < limit; ++i) {
        if (i > 0) std::cout << ",";
        std::cout << "{\"byte\":" << static_cast<int>(top[i].sym)
                  << ",\"count\":" << top[i].count << "}";
    }
    std::cout << "]}\n";
    return 0;
}

int cmdBenchmark(int argc, char** argv) {
    std::string inPath = getArg(argc, argv, "--in");
    std::string maxOutStr = getArg(argc, argv, "--max-out");
    uint64_t maxOutBytes = maxOutStr.empty() ? DEFAULT_MAX_OUTPUT_BYTES : std::stoull(maxOutStr);
    if (inPath.empty()) {
        throw std::invalid_argument("benchmark requires --in");
    }

    auto input = readFileBytes(inPath);
    if (input.size() > maxOutBytes) {
        throw std::runtime_error("Input exceeds max output limit");
    }

    const std::array<CodecId, 4> codecs = {
        CodecId::HUFFMAN, CodecId::LZW, CodecId::RLE, CodecId::STORE
    };
    std::vector<CandidateResult> results;
    for (CodecId c : codecs) {
        results.push_back(runCandidate(c, input, maxOutBytes));
    }

    const CandidateResult* winner = &results[3]; // STORE
    for (size_t i = 0; i < 3; ++i) {
        if (results[i].roundTripValid && results[i].encoded.size() < winner->encoded.size()) {
            winner = &results[i];
        }
    }

    std::cout << std::fixed << std::setprecision(4)
              << "{"
              << "\"status\":\"ok\","
              << "\"originalBytes\":" << input.size() << ","
              << "\"winner\":\"" << codecToString(winner->codec) << "\","
              << "\"results\":[";
    for (size_t i = 0; i < results.size(); ++i) {
        const auto& r = results[i];
        double savingsPct = (input.empty())
            ? 0.0
            : (100.0 * (static_cast<double>(input.size()) - static_cast<double>(r.encoded.size())) /
               static_cast<double>(input.size()));
        if (i > 0) std::cout << ",";
        std::cout << "{"
                  << "\"codec\":\"" << codecToString(r.codec) << "\","
                  << "\"originalBytes\":" << input.size() << ","
                  << "\"storedBytes\":" << r.encoded.size() << ","
                  << "\"savingsPercent\":" << savingsPct << ","
                  << "\"durationMs\":" << r.durationMs << ","
                  << "\"roundTripValid\":" << (r.roundTripValid ? "true" : "false")
                  << "}";
    }
    std::cout << "]}\n";
    return 0;
}

} // namespace

int main(int argc, char** argv) {
    try {
        if (argc < 2) {
            std::cerr << "Usage: smartvault-engine <compress|decompress|analyze|benchmark> [options]\n";
            return 2;
        }
        std::string cmd = argv[1];
        if (cmd == "compress") return cmdCompress(argc, argv);
        if (cmd == "decompress") return cmdDecompress(argc, argv);
        if (cmd == "analyze") return cmdAnalyze(argc, argv);
        if (cmd == "benchmark") return cmdBenchmark(argc, argv);
        std::cerr << "Unknown command: " << cmd << "\n";
        return 2;
    } catch (const std::exception& ex) {
        std::cout << "{\"status\":\"error\",\"error\":\"" << jsonEscape(ex.what()) << "\"}\n";
        std::cerr << "Error: " << ex.what() << "\n";
        return 1;
    }
}
