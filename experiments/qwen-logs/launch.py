"""Start a long Modal job that no local process can cancel, and check on it.

`modal run --detach` from a shell is not enough: on 2026-12-07 the first Kilic-Eye v1 run was cancelled at step 250
of 438 when the shell that held the client was killed. Here the app is deployed and the call is *spawned* on it, so it
runs to the end whatever happens to this machine. `train` also checkpoints and resumes by itself after a pre-emption.

    ~/.venvs/modal-cli/bin/modal deploy experiments/qwen-logs/app.py::APP
    ~/.venvs/modal-cli/bin/python experiments/qwen-logs/launch.py train --data v1 --run kilic-eye-v1
    ~/.venvs/modal-cli/bin/python experiments/qwen-logs/launch.py eval --run kilic-eye-v1      (or --run base)
    ~/.venvs/modal-cli/bin/python experiments/qwen-logs/launch.py status <call id>

`eval` builds the cases here (their answer keys come from this repository's git history) and spawns `evaluate`,
which reads every case on Modal and keeps the results in /vol/eval; `status` prints its summary when it is done.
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
    e = sub.add_parser("eval")
    e.add_argument("--run", required=True)
    e.add_argument("--only", default="", help="comma-separated parts of case ids")
    s = sub.add_parser("status")
    s.add_argument("call_id")
    a = ap.parse_args()
    if a.cmd == "train":
        call = modal.Function.from_name(APP, "train").spawn(data=a.data, run=a.run, epochs=a.epochs, lr=a.lr)
        print(call.object_id)
        return
    if a.cmd == "eval":
        import app as kilic   # the same directory; builds the case list from git history
        cases, sources = kilic.eval_cases()
        if a.only:
            cases = [c for c in cases if any(o in c["id"] for o in a.only.split(","))]
        call = modal.Function.from_name(APP, "evaluate").spawn(a.run, cases, sources)
        print(call.object_id, f"({len(cases)} cases)")
        return
    call = modal.FunctionCall.from_id(a.call_id)
    try:
        print(json.dumps(call.get(timeout=0), ensure_ascii=False))
    except TimeoutError:
        print("running")


if __name__ == "__main__":
    main()
