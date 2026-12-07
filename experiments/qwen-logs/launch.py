"""Start a long Modal job that no local process can cancel, and check on it.

`modal run --detach` from a shell is not enough: on 2026-12-07 the first Kilic-Eye v1 run was cancelled at step 250
of 438 when the shell that held the client was killed. Here the app is deployed and the call is *spawned* on it, so it
runs to the end whatever happens to this machine. `train` also checkpoints and resumes by itself after a pre-emption.

    ~/.venvs/modal-cli/bin/modal deploy experiments/qwen-logs/app.py::APP
    ~/.venvs/modal-cli/bin/python experiments/qwen-logs/launch.py train --data v1 --run kilic-eye-v1
    ~/.venvs/modal-cli/bin/python experiments/qwen-logs/launch.py status <call id>
"""
import argparse
import json

import modal

APP = "geomodel3d-qwen-logs"


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    t = sub.add_parser("train")
    t.add_argument("--data", default="v1")
    t.add_argument("--run", required=True)
    t.add_argument("--epochs", type=float, default=1.0)
    t.add_argument("--lr", type=float, default=2e-5)
    s = sub.add_parser("status")
    s.add_argument("call_id")
    a = ap.parse_args()
    if a.cmd == "train":
        call = modal.Function.from_name(APP, "train").spawn(data=a.data, run=a.run, epochs=a.epochs, lr=a.lr)
        print(call.object_id)
        return
    call = modal.FunctionCall.from_id(a.call_id)
    try:
        print(json.dumps(call.get(timeout=0)))
    except TimeoutError:
        print("running")


if __name__ == "__main__":
    main()
