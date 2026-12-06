import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { Harness, createRegistry } from "@earendil-works/pi-durable";
import { createModels, fauxAssistantMessage, fauxProvider } from "@earendil-works/pi-ai";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";

const faux = fauxProvider();
const models = createModels();
models.setProvider(faux.provider);
faux.setResponses([fauxAssistantMessage("compiled and durable")]);
const storage = await openNodeSqliteStorage("./compiled.sqlite");
const harness = await Harness.open(storage, { models, registry: createRegistry() }, context);
const root = await harness.root(context, { agent: { model: { provider: faux.provider.id, modelId: faux.getModel().id } } });
const sub = await root.submit({ type: "input", content: "hi" }, context);
const settled = await sub.wait(context);
const page = await root.entries({ order: "ascending" }, 10, undefined, context);
console.log("compiled run:", settled.status, page.items.map((r: any) => r.kind).join(","));
console.log("settled detail:", JSON.stringify(settled).slice(0, 800));
await harness.close(context);
