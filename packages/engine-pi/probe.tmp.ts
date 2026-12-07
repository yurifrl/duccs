import { availableModels, createModelCatalog, reactionModel } from "./src/model"

const catalog = createModelCatalog()
console.log("providers", catalog.getProviders().map((p) => p.id).join(","))
const t0 = Date.now()
const available = await availableModels(catalog)
console.log("refresh+list ms", Date.now() - t0)
for (const p of available) console.log(p.id, p.models.length, p.models.slice(0, 6).map((m) => m.id).join(" "))
console.log("reaction", JSON.stringify(await reactionModel(catalog)))
process.exit(0)
