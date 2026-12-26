# Sensor windows

`windows(chunks)` in src/windows.mjs consumes finite arrays of chunks of readings.
Readings are safe integers or null. Compute one result per nonempty run between
null delimiters, including a final unterminated run. Chunk boundaries have no
meaning and empty chunks are valid. Ignore leading, repeated or trailing nulls.

Return an array of {min, max, count} objects in stream order. Include zeroes,
negatives and repeated readings. Never modify the source. Invalid readings
throw RangeError("reading N") at the first bad value with one-based absolute
position, including delimiters. Validate in stream order.
