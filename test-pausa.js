// Simulación offline de reconcileCustomer con la API de Shopify simulada (no hace
// ninguna llamada real). Verifica la política de pausa: baja del club a los 15 días,
// igual que la cancelación.   Uso: node test-pausa.js
const Module = require("module");
const path = require("path");

const DAY = 86400000;
const now = Date.now();
const iso = (d) => new Date(d).toISOString();
const dateTag = (d) => new Date(d).toISOString().slice(0, 10);

// --- estado del escenario actual ---
let scenario = null;
let calls = null;

function fakeGraphQL(query, vars) {
  if (query.includes("tagsAdd")) {
    calls.added.push(...vars.tags);
    return { tagsAdd: { userErrors: [] } };
  }
  if (query.includes("tagsRemove")) {
    calls.removed.push(...vars.tags);
    return { tagsRemove: { userErrors: [] } };
  }
  if (query.includes("reverse: true")) {
    return {
      customer: {
        displayName: scenario.name,
        email: "test@example.com",
        tags: scenario.customerTags,
        orders: { nodes: scenario.orders },
      },
    };
  }
  if (query.includes("$query: String!")) {
    return { orders: { nodes: [] } };
  }
  if (query.includes("{ id tags }")) {
    return { customer: { id: vars.id, tags: scenario.customerTags } };
  }
  throw new Error("query no reconocida: " + query.slice(0, 80));
}

const origLoad = Module._load;
Module._load = function (request, parent) {
  if (request === "./shopifyAuth" && parent && parent.filename.startsWith(__dirname)) {
    return { shopifyGraphQL: fakeGraphQL };
  }
  return origLoad.apply(this, arguments);
};

const { reconcileCustomer } = require(path.join(__dirname, "vipClub.js"));

function annualOrder(daysAgo) {
  return {
    id: "gid://shopify/Order/" + daysAgo,
    createdAt: iso(now - daysAgo * DAY),
    tags: ["Subify subscription"],
    discountCodes: [],
    lineItems: {
      nodes: [
        {
          title: "Optimum Woman",
          variant: { title: "Anual" },
          sellingPlan: { name: "Plan Anual" },
        },
      ],
    },
  };
}

const CLUB = "Club-Semestral-Anual-Woman";
let failures = 0;

async function run(name, sc, check) {
  scenario = sc;
  scenario.name = name;
  calls = { added: [], removed: [] };
  // silenciar logs del diagnóstico
  const log = console.log;
  console.log = () => {};
  try {
    await reconcileCustomer("gid://shopify/Customer/1", now);
  } finally {
    console.log = log;
  }
  const errs = check(calls);
  if (errs.length) {
    failures++;
    console.log(`❌ ${name}`);
    errs.forEach((e) => console.log("   - " + e));
  } else {
    console.log(`✅ ${name}  (added: [${calls.added}] removed: [${calls.removed}])`);
  }
}

(async () => {
  const today = dateTag(now);

  // 1. Pausado, anual, con etiqueta del club, sin marca → se pone la marca hoy y conserva el club
  await run(
    "pausa: 1ª noche → marca club-baja, conserva club",
    {
      customerTags: ["Has Paused Subscription", CLUB],
      orders: [annualOrder(200)],
    },
    (c) => {
      const e = [];
      if (!c.added.includes("club-baja-" + today)) e.push("no añadió la marca club-baja-" + today);
      if (c.removed.includes(CLUB)) e.push("quitó la etiqueta del club la primera noche");
      return e;
    },
  );

  // 2. Pausado con marca de hace 16 días → baja: quita club + marca
  await run(
    "pausa: marca de 16 días → baja del club",
    {
      customerTags: ["Has Paused Subscription", CLUB, "club-baja-" + dateTag(now - 16 * DAY)],
      orders: [annualOrder(200)],
    },
    (c) => {
      const e = [];
      if (!c.removed.includes(CLUB)) e.push("no quitó la etiqueta del club");
      if (!c.removed.includes("club-baja-" + dateTag(now - 16 * DAY))) e.push("no quitó la marca");
      if (c.added.length) e.push("añadió etiquetas inesperadas: " + c.added);
      return e;
    },
  );

  // 3. Pausado, marca de 16 días, pero pedido de hace 10 días (posterior a la marca) → válvula: anula la marca, conserva club
  await run(
    "pausa: pedido posterior a la marca → marca anulada, conserva club",
    {
      customerTags: ["Has Paused Subscription", CLUB, "club-baja-" + dateTag(now - 16 * DAY)],
      orders: [annualOrder(200), annualOrder(10)],
    },
    (c) => {
      const e = [];
      if (c.removed.includes(CLUB)) e.push("quitó la etiqueta del club pese a la válvula");
      if (!c.removed.includes("club-baja-" + dateTag(now - 16 * DAY))) e.push("no anuló la marca");
      return e;
    },
  );

  // 4. Reactivó (Has Active vuelve) con marca pendiente → marca retirada sin efecto
  await run(
    "reactivación: marca retirada, conserva club",
    {
      customerTags: ["Has Active Subscription", "Has Paused Subscription", CLUB, "club-baja-" + dateTag(now - 5 * DAY)],
      orders: [annualOrder(200)],
    },
    (c) => {
      const e = [];
      if (c.removed.includes(CLUB)) e.push("quitó la etiqueta del club");
      if (!c.removed.includes("club-baja-" + dateTag(now - 5 * DAY))) e.push("no retiró la marca");
      return e;
    },
  );

  // 5. Cancelado (regresión): 1ª noche → marca, conserva club
  await run(
    "cancelación (regresión): 1ª noche → marca",
    {
      customerTags: ["Has Cancelled Subscription", CLUB],
      orders: [annualOrder(200)],
    },
    (c) => {
      const e = [];
      if (!c.added.includes("club-baja-" + today)) e.push("no añadió la marca");
      if (c.removed.includes(CLUB)) e.push("quitó la etiqueta del club la primera noche");
      return e;
    },
  );

  // 6. Pausado SIN etiqueta del club → nunca la gana estando pausado (y sin marca)
  await run(
    "pausa sin club: no gana etiquetas ni marca",
    {
      customerTags: ["Has Paused Subscription"],
      orders: [annualOrder(200)],
    },
    (c) => {
      const e = [];
      if (c.added.length) e.push("añadió etiquetas: " + c.added);
      return e;
    },
  );

  // 7. Activo sin incidencias (regresión): conserva/gana club, nada de marcas
  await run(
    "activo (regresión): gana/conserva club sin marcas",
    {
      customerTags: ["Has Active Subscription"],
      orders: [annualOrder(200)],
    },
    (c) => {
      const e = [];
      if (!c.added.includes(CLUB)) e.push("no añadió la etiqueta del club");
      if (c.added.some((t) => t.startsWith("club-baja-"))) e.push("añadió una marca de baja");
      return e;
    },
  );

  // 8. Pausa en una línea con otra suscripción activa → no hay baja pendiente (protección por cliente)
  await run(
    "pausa con otra suscripción activa: sin marca, conserva club",
    {
      customerTags: ["Has Active Subscription", "Has Paused Subscription", CLUB],
      orders: [annualOrder(200)],
    },
    (c) => {
      const e = [];
      if (c.added.some((t) => t.startsWith("club-baja-"))) e.push("añadió una marca de baja");
      if (c.removed.includes(CLUB)) e.push("quitó la etiqueta del club");
      return e;
    },
  );

  console.log(failures ? `\n${failures} caso(s) fallido(s)` : "\n✅ test-pausa: todos los casos correctos.");
  process.exit(failures ? 1 : 0);
})();
