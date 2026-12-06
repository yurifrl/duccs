// Worker: returns a deterministic rotation for one ring.
import { parentPort, workerData } from "node:worker_threads";
import crypto from "node:crypto";

const h = crypto.createHash("sha256").update(`${workerData.seed}:${workerData.ring}`).digest();
parentPort.postMessage((h[0] / 255) * 360);
