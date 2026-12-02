cmake_minimum_required(VERSION 3.16)
project(smartvault_engine LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_executable(smartvault-engine
    src/main.cpp
    src/huffman.cpp
    src/lzw.cpp
    src/rle.cpp
)

target_include_directories(smartvault-engine PRIVATE src)

enable_testing()
add_executable(engine_test
    tests/engine_test.cpp
    src/huffman.cpp
    src/lzw.cpp
    src/rle.cpp
)
target_include_directories(engine_test PRIVATE src)
add_test(NAME engine_roundtrip COMMAND engine_test)
