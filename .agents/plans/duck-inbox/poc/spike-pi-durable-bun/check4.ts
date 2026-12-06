import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import { fauxProvider, fauxAssistantMessage } from "@earendil-works/pi-ai/providers/faux";
import { createRegistry, Harness } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";

const context = BACKGROUND_CONTEXT;
const faux = fauxProvider();
const models = createModels();
models.setProvider(faux.provider);

const storage = await openNodeSqliteStorage("./spike.sqlite");
const harness = await Harness.open(storage, { models, registry: createRegistry() }, context);
const root = await harness.root(context);
const page = await root.entries({ order: "ascending" }, 10, undefined, context);
console.log("reopened root id =", root.id);
console.log("kinds =", page.items.map((r: any) => r.kind).join(","));
console.log("record keys =", Object.keys(page.items[0] as any).join(","));
await harness.close(context);
