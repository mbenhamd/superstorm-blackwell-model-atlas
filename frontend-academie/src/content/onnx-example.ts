// The three inference lessons share this graph and the same tensor names.
export const graphExamplePython = `import numpy as np
import onnx
import onnxruntime as ort
from onnx import TensorProto, helper, numpy_helper

def tensor(name):
    return helper.make_tensor_value_info(name, TensorProto.FLOAT, ["B", 2])

weights = np.array([[1, 2], [-1, 1]], dtype=np.float32)
bias = np.array([-4, 1], dtype=np.float32)
nodes = [
    helper.make_node("MatMul", ["x", "W"], ["produit"]),
    helper.make_node("Add", ["produit", "b"], ["somme"]),
    helper.make_node("Relu", ["somme"], ["y"]),
]
graph = helper.make_graph(
    nodes, "projection", [tensor("x")], [tensor("y")],
    [numpy_helper.from_array(weights, "W"), numpy_helper.from_array(bias, "b")],
)
model = helper.make_model(
    graph, ir_version=8, opset_imports=[helper.make_opsetid("", 17)]
)
onnx.checker.check_model(model)
onnx.save(model, "projection.onnx")

session = ort.InferenceSession("projection.onnx", providers=["CPUExecutionProvider"])
x = np.array([[2, -1]], dtype=np.float32)
y = session.run(["y"], {"x": x})[0]
np.testing.assert_array_equal(y, [[0, 4]])
print(y.tolist())`

export const cpuProfilePython = `import json
import numpy as np
import onnxruntime as ort

x = np.array([[2, -1]], dtype=np.float32)
for level in ("ORT_DISABLE_ALL", "ORT_ENABLE_ALL"):
    options = ort.SessionOptions()
    options.enable_profiling = True
    options.graph_optimization_level = getattr(ort.GraphOptimizationLevel, level)
    session = ort.InferenceSession(
        "projection.onnx", sess_options=options, providers=["CPUExecutionProvider"]
    )
    y = session.run(["y"], {"x": x})[0]
    np.testing.assert_array_equal(y, [[0, 4]])
    with open(session.end_profiling(), encoding="utf-8") as trace:
        events = json.load(trace)
    print(level)
    for event in events:
        args = event.get("args", {})
        if event.get("cat") == "Node" and args.get("provider"):
            print(args["op_name"], args["provider"])`

export const intelPluginPython = `import json
import numpy as np
import onnxruntime as ort
import onnxruntime_ep_openvino as plugin

ort.register_execution_provider_library("openvino_ep", plugin.get_library_path())
devices = [d for d in ort.get_ep_devices() if d.ep_name == plugin.get_ep_name()]
print("Cibles OpenVINO :", [d.ep_metadata.get("ov_device") for d in devices])
cible = "GPU"  # Choisir un identifiant affiché, par exemple CPU, GPU.1 ou NPU.
device = next((d for d in devices if d.ep_metadata.get("ov_device") == cible), None)
if device is None:
    raise RuntimeError(f"Périphérique OpenVINO absent : {cible}")

options = ort.SessionOptions()
options.enable_profiling = True
parametres = {"reshape_input": "x[1,2]"} if cible == "NPU" else {}
options.add_provider_for_devices([device], parametres)
session = ort.InferenceSession("projection.onnx", sess_options=options)
x = np.array([[2, -1]], dtype=np.float32)
y = session.run(["y"], {"x": x})[0]
np.testing.assert_allclose(y, [[0, 4]], rtol=1e-4, atol=1e-5)
print("Sortie :", y.tolist())
fournisseurs_observes = set()
with open(session.end_profiling(), encoding="utf-8") as trace:
    for event in json.load(trace):
        args = event.get("args", {})
        if event.get("cat") == "Node" and args.get("provider"):
            fournisseurs_observes.add(args["provider"])
            print(args["op_name"], args["provider"])
if plugin.get_ep_name() not in fournisseurs_observes:
    print("Aucune région OpenVINO identifiée dans les événements de nœuds.")`
