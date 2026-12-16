import * as engram from "./edge-engram"
import * as local from "./edge-llamacpp"
import * as qualcomm from "./edge-qnn"
import * as network from "./edge-infiniband"
import * as loraDeep from "./lora-deep"
import * as harnais from "./harnais"
import * as runtimes from "./inference-runtimes"
import * as selfSupervised from "./self-supervised"
import * as kernelsHardware from "./kernels-hardware"
import * as kernelsLlmOps from "./kernels-llm-ops"
import * as kernelsSystemsPlatform from "./kernels-systems-platform"

export const edgeModules = [
  engram,
  local,
  qualcomm,
  network,
  loraDeep,
  harnais,
  runtimes,
  selfSupervised,
  kernelsHardware,
  kernelsLlmOps,
  kernelsSystemsPlatform,
]
