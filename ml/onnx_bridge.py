"""Lightweight persistent stdin/stdout ONNX inference bridge for Sellipi.lk Node.js server.

Loads `brahmi_classifier.onnx` once into memory and serves batched float32
`(N, 1, 64, 64)` inference requests over newline-delimited JSON in ~2 ms/batch.
"""

from __future__ import annotations

import base64
import json
import sys

import numpy as np
import onnxruntime as ort


def main() -> None:
    if len(sys.argv) < 2:
        sys.stderr.write("Usage: onnx_bridge.py <model.onnx>\n")
        sys.exit(1)

    model_path = sys.argv[1]
    session = ort.InferenceSession(model_path, providers=["CPUExecutionProvider"])
    input_name = session.get_inputs()[0].name
    output_name = session.get_outputs()[0].name

    # Signal readiness to parent Node process
    sys.stdout.write(json.dumps({"ready": True}) + "\n")
    sys.stdout.flush()

    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            shape = req["shape"]
            raw_bytes = base64.b64decode(req["dataB64"])
            arr = np.frombuffer(raw_bytes, dtype=np.float32).reshape(shape)
            logits = session.run([output_name], {input_name: arr})[0]
            out_b64 = base64.b64encode(np.ascontiguousarray(logits, dtype=np.float32).tobytes()).decode("ascii")
            resp = {"id": req_id, "shape": list(logits.shape), "logitsB64": out_b64}
        except Exception as exc:  # pragma: no cover
            resp = {"id": req_id, "error": str(exc)}

        sys.stdout.write(json.dumps(resp) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
