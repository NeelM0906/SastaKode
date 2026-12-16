# Long conversation track

Separate from the main evaluation. The same ten messages are sent in order to Sastakode and OpenCode on DeepSeek V4.1 Flash 1214, twice per gateway. Use the public Lodash 4.17.21 implementation and its real test source, in sequential sections, without duplicated padding. This is a deliberate context stress test. The final request is to implement a small integration using requirements introduced, then amended, over the conversation.

Record actual upstream token counts per generation. Report first passage above 50k, 100k and 200k prompt tokens including cached input, peak input, total input, cache reads, answers and final external checks. Count a solution only if the session finishes normally and both checks pass. Report partial sessions as failures including spend. Report separately from standard tasks because long requests have different costs and latency. Do not use the long answers as training examples or expose the answer key to the agents.
