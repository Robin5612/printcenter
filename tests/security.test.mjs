import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import worker from "../dist/server/index.js";

function database() {
  const sql = new DatabaseSync(":memory:");
  for (const f of readdirSync("drizzle")
    .filter((f) => f.endsWith(".sql"))
    .sort())
    sql.exec(readFileSync("drizzle/" + f, "utf8"));
  sql.exec(`
    INSERT INTO backend_users(id,name,email,password_hash,role,active) VALUES(1,'Test','admin@test.local','discard-me','Admin',1);
    INSERT INTO customers(id,customer_number,name,markup_percent) VALUES(1,'K-1','Company',20),(2,'K-2','Other Company',10);
    INSERT INTO suppliers(id,supplier_number,name) VALUES(1,'L-1','Private Press');
    INSERT INTO articles(id,customer_id,supplier_id,sku,designation_1,unit_price) VALUES(1,1,1,'A','Flyer',11),(2,2,1,'B','Other',22),(3,1,1,'C','Banner',20);
    INSERT INTO workflow_settings(id,request_template,supplier_offer_subject,offer_email,order_email,offer_template,order_template,confirmation_template) VALUES(1,'{supplier}','Offer','','','Offer','Order','Confirm');
  `);
  return {
    sql,
    prepare(query) {
      const stmt = sql.prepare(query);
      let params = [];
      return {
        bind(...p) {
          params = p;
          return this;
        },
        first() {
          return stmt.get(...params) ?? null;
        },
        all() {
          return { results: stmt.all(...params) };
        },
        run() {
          const r = stmt.run(...params);
          return { meta: { ...r, last_row_id: r.lastInsertRowid } };
        },
      };
    },
    async batch(statements) {
      sql.exec("BEGIN");
      try {
        const result = statements.map((s) => s.run());
        sql.exec("COMMIT");
        return result;
      } catch (e) {
        sql.exec("ROLLBACK");
        throw e;
      }
    },
  };
}
test("server sessions, tenant and file separation, scoped quotes and orders", async () => {
  const DB = database();
  const env = {
    DB,
    PRINTCENTER_OWNER_EMAIL: "owner@example.test",
    FILES: { head: async () => null },
  };
  const origin = "https://example.test";
  const call =
    (scope, cookie = "", headers = {}) =>
    async (path, method = "GET", data, expected = 200) => {
      const res = await worker.fetch(
        new Request(origin + "/api/" + path, {
          method,
          headers: {
            origin,
            cookie,
            "X-Printcenter": scope,
            "Content-Type": "application/json",
            ...headers,
          },
          body: data ? JSON.stringify(data) : undefined,
        }),
        env,
        {},
      );
      const body = await res.json();
      assert.equal(res.status, expected, path + " " + (body?.error ?? ""));
      return { ...body, cookie: res.headers.get("set-cookie")?.split(";")[0] };
    };
  const anon = call("backend");
  await anon("state", "GET", null, 401);
  await anon("system-data", "DELETE", {}, 401);
  await anon("files/uploads%2Fother", "GET", null, 403);
  const password = crypto.randomUUID();
  await anon("setup", "POST", { password }, 403);
  await anon(
    "login",
    "POST",
    { email: "admin@test.local", password: "discard-me" },
    401,
  );
  const owner = call("backend", "", {
    "oai-authenticated-user-email": env.PRINTCENTER_OWNER_EMAIL,
    "oai-authenticated-user-id": "owner",
  });
  await call("backend", "", {
    "oai-authenticated-user-email": "other@example.test",
    "oai-authenticated-user-id": "other",
  })("setup", "POST", { password }, 403);
  const admin = await owner("setup", "POST", { password });
  await owner("setup", "POST", { password }, 409);
  const backend = call("backend", admin.cookie);
  await anon(
    "login",
    "POST",
    { email: "admin@test.local", password: "discard-me" },
    401,
  );
  await anon("login", "POST", { email: "admin@test.local", password });
  await call("backend", admin.cookie, { origin: "https://other.test" })(
    "system-data",
    "DELETE",
    {},
    403,
  );
  const email = "employee@test.local";
  const employee = await backend(
    "customers/1/employees",
    "POST",
    { name: "One", email, phone: "", password },
    201,
  );
  assert.ok(!employee.password);
  const state = await backend("state");
  assert.doesNotMatch(JSON.stringify(state), /pc2\$|discard-me/);
  await backend("state", "PUT", state);
  await call("customer")(
    "login",
    "POST",
    { email, password, customerNumber: "K-2" },
    401,
  );
  const { cookie } = await call("customer")("login", "POST", {
    email,
    password,
    customerNumber: "K-1",
  });
  const customer = call("customer", cookie);
  await customer("state", "PUT", {}, 403);
  await customer("email-senders", "GET", null, 403);
  await call("backend", cookie)("state", "GET", null, 401);
  const snapshot = await customer("state");
  assert.deepEqual(snapshot.articles.map((a) => a.id).sort(), [1, 3]);
  assert.doesNotMatch(
    JSON.stringify(snapshot),
    /Private Press|Other Company|admin@test|pc2\$/,
  );
  const data = {
    articleId: 1,
    quantities: [100, 200],
    deliveryDate: "2030-03-01",
  };
  await customer(
    "action",
    "POST",
    { kind: "request", data: { ...data, articleId: 2 } },
    403,
  );
  await customer(
    "action",
    "POST",
    {
      kind: "request",
      data: {
        ...data,
        printFile: "x.pdf",
        printFileUrl: "/api/files/uploads%2Fother",
      },
    },
    403,
  );
  for (const collective of [false, true]) {
    const items = collective ? [data, { ...data, articleId: 3 }] : undefined;
    const result = await customer("action", "POST", {
      kind: "request",
      data: { ...data, items },
    });
    const request = (await backend("state")).documents.find(
      (d) => d.number === result.number,
    );
    assert.ok(request.supplierToken);
    await backend("state", "PUT", state, 409);
    const supplierLogin = await call("supplier")("login", "POST", {
      token: request.supplierToken,
    });
    const supplier = call("supplier", supplierLogin.cookie);
    const ss = await supplier("state");
    assert.equal(ss.documents.length, 1);
    assert.equal(ss.customers.length, 0);
    const options = [
      { quantity: 100, supplierTotal: 50 },
      { quantity: 200, unitPrice: 0.4 },
    ];
    const quote = await supplier("action", "POST", {
      kind: "offer",
      data: {
        requestId: request.id,
        deliveryDate: data.deliveryDate,
        options,
        items: items?.map((i) => ({ articleId: i.articleId, options })),
      },
    });
    await supplier("state", "GET", null, 401);
    await call("supplier")(
      "login",
      "POST",
      { token: request.supplierToken },
      401,
    );
    const portal = await customer("state");
    assert.ok(!JSON.stringify(portal).includes(request.supplierToken));
    assert.doesNotMatch(JSON.stringify(portal), /Private Press/);
    const offer = portal.documents.find((d) => d.number === quote.number);
    assert.equal(offer.total, collective ? 120 : 60);
    const order = {
      kind: "accept",
      data: {
        offerId: offer.id,
        quantity: 200,
        itemQuantities: { 1: 200, 3: 200 },
      },
    };
    await customer("action", "POST", order);
    await customer("action", "POST", order, 403);
    const docs = (await customer("state")).documents;
    assert.ok(!docs.some((d) => d.type === "Bestellung"));
    assert.equal(
      docs.find(
        (d) => d.projectId === request.id && d.type === "Auftragsbestätigung",
      ).total,
      collective ? 192 : 96,
    );
  }
  const preview = await backend(
    "portal-previews",
    "POST",
    { customerId: 1, employeeId: employee.id },
    201,
  );
  await anon("portal-previews/" + preview.token, "POST", {}, 401);
  const opened = await backend("portal-previews/" + preview.token, "POST");
  await call("preview", opened.cookie + "; " + admin.cookie)("state");
  await backend("logout", "POST");
  await call("preview", opened.cookie + "; " + admin.cookie)(
    "state",
    "GET",
    null,
    401,
  );
  const resetToken = crypto.randomUUID();
  const { createHash } = await import("node:crypto");
  const digest = (value) => createHash("sha256").update(value).digest("hex");
  const row = DB.sql
    .prepare("SELECT * FROM customer_employees WHERE id=?")
    .get(employee.id);
  const signature = digest(
    row.email +
      digest(
        JSON.stringify([row.id, row.customer_id, null, row.password_hash]),
      ),
  );
  DB.sql
    .prepare("INSERT INTO app_meta(key,value) VALUES (?,?)")
    .run(
      "reset:customer:" + digest(resetToken),
      JSON.stringify({ id: row.id, signature, expiresAt: Date.now() + 300000 }),
    );
  const reset = "customer-password-resets/" + resetToken;
  await anon(reset, "POST", { password: crypto.randomUUID() });
  await anon(reset, "POST", { password }, 400);
  await customer("state", "GET", null, 401);
  await customer("logout", "POST");
  await customer("state", "GET", null, 401);
  DB.sql.close();
});
