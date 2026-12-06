try {
  const m = await import("node:sqlite");
  console.log("node:sqlite OK exports:", Object.keys(m).join(","));
  const db = new m.DatabaseSync(":memory:");
  db.exec("create table t (id integer primary key, v text)");
  db.prepare("insert into t (v) values (?)").run("hi");
  console.log("roundtrip:", JSON.stringify(db.prepare("select * from t").all()));
  db.close();
} catch (e: any) {
  console.log("node:sqlite FAIL:", e?.code ?? "", e?.message ?? String(e));
  process.exitCode = 1;
}
