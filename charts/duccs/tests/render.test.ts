import { describe, expect, test } from "bun:test"

const origin = "https://workspace.example.org"
const image = { tag: "sha-example" }
const digest = "sha256:" + "a".repeat(64)
const privateRoute = {
  origin: origin + ":8443",
  image: { digest },
  imagePullSecrets: [{ name: "registry" }],
  existingSecret: "workspace-db",
  auth: { existingSecret: "workspace-login" },
  virtualService: { enabled: true, gateways: ["ingress/private"] },
  clusterDomain: "cluster.example",
}

function template(values: object) {
  return Bun.spawnSync(["helm", "template", "duccs", "..", "--namespace", "office", "--values", "-"], {
    cwd: import.meta.dir,
    stdin: Buffer.from(JSON.stringify(values)),
  })
}

function render(values: object) {
  const result = template(values)
  if (result.exitCode !== 0) throw new Error(result.stderr.toString())
  const documents = Bun.YAML.parse(result.stdout.toString())
  if (!Array.isArray(documents)) throw new Error("Expected multiple Kubernetes objects")
  return Object.fromEntries(documents.map((doc) => [doc.kind, doc]))
}

describe.skipIf(!Bun.which("helm"))("DUCCS chart", () => {
  test("the private service selects a single read-only database owner", () => {
    const result = render({ origin, image })
    expect(Object.keys(result).sort()).toEqual(["Deployment", "Service"])
    const deployment = result.Deployment.spec
    const service = result.Service.spec
    const pod = deployment.template.spec
    const [server] = pod.containers
    expect(deployment.replicas).toBe(1)
    expect(deployment.strategy).toEqual({ type: "Recreate" })
    expect(service.type).toBe("ClusterIP")
    expect(service.selector).toEqual(deployment.selector.matchLabels)
    expect(deployment.template.metadata.labels).toMatchObject(service.selector)
    expect(service.ports[0]).toMatchObject({ port: 3000, targetPort: "http" })
    expect(server.ports[0]).toMatchObject({ name: "http", containerPort: 3000 })
    expect(server.image).toBe("ghcr.io/yurifrl/duccs:sha-example")
    expect(server.envFrom).toBeUndefined()
    expect(server.env).toContainEqual({ name: "DUCC_ORIGIN", value: origin })
    expect(pod.automountServiceAccountToken).toBe(false)
    expect(pod.volumes).toBeUndefined()
    expect(pod.securityContext).toMatchObject({
      runAsNonRoot: true, runAsUser: 65532, runAsGroup: 65532, seccompProfile: { type: "RuntimeDefault" },
    })
    expect(server.securityContext).toMatchObject({
      readOnlyRootFilesystem: true, allowPrivilegeEscalation: false, capabilities: { drop: ["ALL"] },
    })
    expect(server.startupProbe.httpGet).toEqual({ path: "/healthz", port: "http" })
    expect(server.livenessProbe.httpGet).toEqual({ path: "/healthz", port: "http" })
    expect(server.readinessProbe.httpGet).toEqual({ path: "/readyz", port: "http" })
  })

  test("suspending the writer preserves the deployment, private route and connection references", () => {
    const values = { ...privateRoute, database: { existingSecret: "workspace-postgres" } }
    const running = render(values)
    const paused = render({ ...values, suspended: true })
    expect(paused.Deployment.spec.replicas).toBe(0)
    expect(paused.Deployment.spec.template).toEqual(running.Deployment.spec.template)
    expect(paused.VirtualService).toEqual(running.VirtualService)
    expect(paused.Service).toEqual(running.Service)
  })

  test("an explicitly selected gateway serves this exact origin using referenced Secrets", () => {
    const result = render(privateRoute)
    expect(Object.keys(result).sort()).toEqual(["Deployment", "Service", "VirtualService"])
    const pod = result.Deployment.spec.template.spec
    const [server] = pod.containers
    expect(pod.imagePullSecrets).toEqual(privateRoute.imagePullSecrets)
    expect(server.image).toBe("ghcr.io/yurifrl/duccs@" + digest)
    expect(server.envFrom).toEqual([{ secretRef: { name: "workspace-login" } }])
    expect(server.env).toContainEqual({ name: "DUCC_ORIGIN", value: privateRoute.origin })
    for (const key of ["DATABASE_URL", "DUCC_SECRETS_KEY", "DUCC_TOKEN"]) {
      expect(server.env).toContainEqual({ name: key, valueFrom: { secretKeyRef: { name: "workspace-db", key } } })
    }
    const route = result.VirtualService.spec
    expect(route.gateways).toEqual(["ingress/private"])
    expect(route.hosts).toEqual(["workspace.example.org"])
    expect(route.exportTo).toEqual(["office", "ingress"])
    expect(route.http[0].timeout).toBeUndefined()
    expect(route.http[0].retries).toEqual({ attempts: 0 })
    expect(route.http[0].route).toEqual([
      { destination: { host: "duccs.office.svc.cluster.example", port: { number: 3000 } } },
    ])
  })

  test.each([
    [{ existingSecret: "duccs-pg-app" }, "uri"],
    [{ existingSecret: "custom-db", key: "connection.url" }, "connection.url"],
  ] as const)("reads only DATABASE_URL from %o", (database, dbKey) => {
    const result = render({ ...privateRoute, database })
    const [server] = result.Deployment.spec.template.spec.containers
    const refs = server.env.filter((env: { valueFrom?: unknown }) => env.valueFrom)
    expect(refs).toHaveLength(3)
    expect(refs).toContainEqual({
      name: "DATABASE_URL", valueFrom: { secretKeyRef: { name: database.existingSecret, key: dbKey } },
    })
    for (const key of ["DUCC_SECRETS_KEY", "DUCC_TOKEN"]) {
      expect(refs).toContainEqual({ name: key, valueFrom: { secretKeyRef: { name: privateRoute.existingSecret, key } } })
    }
    expect(server.envFrom).toEqual([{ secretRef: { name: "workspace-login" } }])
  })

  test.skipIf(!Bun.which("istioctl"))("Istio accepts the rendered route offline", () => {
    const result = template(privateRoute)
    expect(result.exitCode).toBe(0)
    const validation = Bun.spawnSync(["istioctl", "validate", "-f", "-"], { stdin: result.stdout })
    if (validation.exitCode !== 0) throw new Error(validation.stderr.toString())
  })

  const rejected = [
    ["missing origin", { origin: "" }],
    ["plaintext origin", { origin: "http://workspace.example.org" }],
    ["origin with a path", { origin: origin + "/path" }],
    ["wildcard host", { origin: "https://*.example.org" }],
    ["invalid port", { origin: origin + ":65536" }],
    ["no image version", { image: {} }],
    ["ambiguous image", { image: { ...image, digest } }],
    ["invalid digest", { image: { digest: "sha256:abc" } }],
    ["missing workspace Secret name", { existingSecret: "" }],
    ["invalid database Secret name", { database: { existingSecret: "other/db" } }],
    ["invalid database key", { database: { existingSecret: "db", key: "credentials/uri" } }],
    ["empty database key", { database: { existingSecret: "db", key: "" } }],
    ["inline database URL", { database: { url: "unsupported" } }],
    ["inline credential", { auth: { clientSecret: "unsupported" } }],
    ["inline password", { auth: { password: "unsupported" } }],
    ["ambiguous suspension", { suspended: "false" }],
    ["multiple writers", { replicas: 2 }],
    ["missing gateway", { virtualService: { enabled: true } }],
    ["mesh routing", { virtualService: { enabled: true, gateways: ["mesh"] } }],
    ["unqualified gateway", { virtualService: { enabled: true, gateways: ["private"] } }],
    ["wildcard gateway", { virtualService: { enabled: true, gateways: ["ingress/*"] } }],
  ] as const
  for (const [reason, invalid] of rejected) {
    test("refuses " + reason, () => {
      const result = template({ origin, image, ...invalid })
      expect(result.exitCode).not.toBe(0)
      expect(result.stdout.length).toBe(0)
    })
  }
})
