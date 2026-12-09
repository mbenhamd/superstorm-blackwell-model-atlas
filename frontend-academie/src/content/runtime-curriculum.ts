import * as vllm from "./runtime-vllm"
import * as sglang from "./runtime-sglang"
import * as dynamo from "./runtime-dynamo"
import * as kernels from "./runtime-kernels"
import * as compilation from "./runtime-compilation"
import * as trace from "./runtime-trace"
import { edgeModules } from "./edge-curriculum"

export const runtimeModules = [trace, vllm, sglang, dynamo, kernels, compilation, ...edgeModules]
