#!/usr/bin/env bun
import { resolve } from "node:path"
import { nightlyVersion, readVersion } from "../packages/contracts/src/version"

/** The name a build of main made now carries. A push asks once, so every installer of that
 * push carries the same name and the feed can list them as one build. */
console.log(nightlyVersion(readVersion(resolve(import.meta.dir, "..")), new Date()))
