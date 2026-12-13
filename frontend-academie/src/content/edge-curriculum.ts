import * as engram from "./edge-engram"
import * as local from "./edge-llamacpp"
import * as qualcomm from "./edge-qnn"
import * as network from "./edge-infiniband"
import * as loraDeep from "./lora-deep"
import * as harnais from "./harnais"
import * as runtimes from "./inference-runtimes"
import * as selfSupervised from "./self-supervised"

export const edgeModules = [engram, local, qualcomm, network, loraDeep, harnais, runtimes, selfSupervised]
