import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
try {
  const s = await openNodeSqliteStorage("./t1.sqlite");
  console.log("storage opened:", s.constructor?.name);
  await s.close();
  console.log("closed ok");
} catch (e: any) {
  console.log("FAIL:", e?.constructor?.name, e?.code ?? "", e?.message ?? String(e));
  process.exitCode = 1;
}
