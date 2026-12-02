#pragma once

#include <cstddef>
#include <cstdint>
#include <vector>

namespace smartvault {

std::vector<uint8_t> huffmanCompressPayload(const std::vector<uint8_t>& input);
std::vector<uint8_t> huffmanDecompressPayload(const uint8_t* payload,
                                              size_t payloadLen,
                                              uint64_t originalSize,
                                              uint64_t maxOutBytes);

} // namespace smartvault
