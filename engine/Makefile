CXX ?= g++
CXXFLAGS ?= -std=c++17 -O2 -Wall -Wextra -Wpedantic
LDFLAGS ?=

ifeq ($(OS),Windows_NT)
  EXT = .exe
  LDFLAGS += -static -static-libgcc -static-libstdc++
else
  EXT =
endif

SRCS = src/main.cpp src/huffman.cpp src/lzw.cpp src/rle.cpp
CODECS = src/huffman.cpp src/lzw.cpp src/rle.cpp

all: bin/smartvault-engine$(EXT)

bin/smartvault-engine$(EXT): $(SRCS) src/codec.hpp src/huffman.hpp src/lzw.hpp src/rle.hpp
	mkdir -p bin
	$(CXX) $(CXXFLAGS) $(SRCS) -o $@ $(LDFLAGS)

test: bin/engine_test$(EXT)
	./bin/engine_test$(EXT)

bin/engine_test$(EXT): tests/engine_test.cpp $(CODECS) src/codec.hpp src/huffman.hpp src/lzw.hpp src/rle.hpp
	mkdir -p bin
	$(CXX) $(CXXFLAGS) tests/engine_test.cpp $(CODECS) -o $@ $(LDFLAGS)

clean:
	rm -rf bin
