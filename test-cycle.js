// test-cycle.js — detección de ciclo y de pedidos de suscripción (funciones puras).
// Uso:  node test-cycle.js
// Los nombres de plan y variante son los reales de la tienda (pedidos 2025-03 → 2026-11).
require("dotenv").config({ quiet: true });
const assert = require("assert");
const {
  getCycleDays,
  tierTagFromSellingPlanName,
  isSubscriptionItem,
  isSubscriptionOrder,
  TAG_MT,
  TAG_SA,
} = require("./vipClub");

// [plan, variante, ciclo esperado]
const CYCLES = [
  ["Monthly", "Suscripción", 30],
  ["Mensual", "Suscripción", 30],
  ["Suscripción - Subscription", "Mensual", 30],
  ["Subscription, Delivery every month", "Suscripción", 30],
  ["Suscripción, entrega cada mes", "Suscripción", 30],
  ["Mensual - Monthly (52€-£46/month)", "Suscripción", 30],
  ["Mensual - Monthly (38.4€-£32.64/month)", "Suscripción", 30],
  ["Suscripción - Woman - Mensual", "Mensual", 30],
  ["Suscripción - Subscription", "Trimestral", 90],
  ["Suscription - Subscription", "Trimestral", 90],
  ["Trimestral - Quarterly (48.75€-£42.66/month)", "Suscripción", 90],
  ["Trimestral - Quarterly (36€-£31.66/month)", "Suscripción", 90],
  ["Suscripción - Subscription", "Semestral", 180],
  // Antes se leía como anual (365) porque "Half-yearly" contiene "year".
  ["Semestral - Half-yearly (45.5€-£39.66/month)", "Suscripción", 180],
  ["Suscripción - Subscription", "Anual", 365],
  ["Suscripción - Subscription", "12 meses", 365],
  ["Anual - Annual (39€-£34/month)", "Suscripción", 365],
  ["Suscripción - Woman - Anual", "Anual", 365],
  // Nombres que hoy no existen en la tienda, por si se crean planes nuevos.
  ["Suscripción - Subscription", "6 meses", 180],
  ["Suscripción - Subscription", "3 meses", 90],
  ["Every 6 months", "", 180],
  ["Every 3 months", "", 90],
  ["Annual", "", 365],
  ["", "", 30],
  [null, undefined, 30],
];

for (const [plan, variant, expected] of CYCLES) {
  assert.strictEqual(
    getCycleDays(plan, variant),
    expected,
    `getCycleDays(${JSON.stringify(plan)}, ${JSON.stringify(variant)})`,
  );
}

// Nivel: semestral y anual → Semestral-Anual; mensual y trimestral → Mensual-Trimestral.
assert.strictEqual(tierTagFromSellingPlanName("Semestral - Half-yearly (45.5€-£39.66/month)", "Suscripción"), TAG_SA);
assert.strictEqual(tierTagFromSellingPlanName("Suscripción - Subscription", "Anual"), TAG_SA);
assert.strictEqual(tierTagFromSellingPlanName("Suscripción - Subscription", "Trimestral"), TAG_MT);
assert.strictEqual(tierTagFromSellingPlanName("Monthly", "Suscripción"), TAG_MT);

// Compras únicas: llevan selling plan pero no son suscripción.
const item = (plan, variant) => ({
  title: "Optimum",
  variant: { title: variant },
  sellingPlan: plan === null ? null : { name: plan },
});
const ONE_TIME = [
  ["Compra única / One time purchase", "Refill"],
  ["Compra única / One time purchase", "Welcome Pack"],
  ["Compra única / One time purchase", "Pack Anual"],
  ["Compra única / One time purchase", "Pack Trimestral"],
  ["Refill", "Compra única"],
  ["Welcome Pack", "Compra única"],
  ["Pack Trimestral - Quarterly Pack", "Compra única"],
];
for (const [plan, variant] of ONE_TIME) {
  assert.strictEqual(isSubscriptionItem(item(plan, variant)), false, `compra única: ${plan} / ${variant}`);
}
for (const [plan, variant] of CYCLES.filter(([p]) => p)) {
  assert.strictEqual(isSubscriptionItem(item(plan, variant)), true, `suscripción: ${plan} / ${variant}`);
}
assert.strictEqual(isSubscriptionItem(item(null, "Suscripción")), false);

const order = (items, tags = []) => ({ tags, lineItems: { nodes: items } });
assert.strictEqual(isSubscriptionOrder(order([item("Monthly", "Suscripción")])), true);
assert.strictEqual(isSubscriptionOrder(order([item("Compra única / One time purchase", "Pack Anual")])), false);
// Pedido mixto: basta un artículo de suscripción.
assert.strictEqual(
  isSubscriptionOrder(order([item("Compra única / One time purchase", "Refill"), item("Mensual", "Suscripción")])),
  true,
);
// Sin selling plan pero etiquetado por Subify.
assert.strictEqual(isSubscriptionOrder(order([item(null, "Suscripción")], ["First Subscription Order", "V"])), true);
assert.strictEqual(isSubscriptionOrder(order([item(null, "Suscripción")], ["V"])), false);

console.log(`✅ test-cycle: ${CYCLES.length} ciclos, ${ONE_TIME.length} compras únicas, todo correcto.`);
