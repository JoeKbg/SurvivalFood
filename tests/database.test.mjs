import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const sql = file => readFileSync(new URL(`../supabase/${file}`, import.meta.url), "utf8");
const admin = "00000000-0000-0000-0000-00000000000a";
const client = "00000000-0000-0000-0000-00000000000c";
const customer = {
  firstName: "Ana", lastName: "Roy", email: "ana@example.com", phone: "+14505550123",
  address: "1 rue X", city: "Longueuil", province: "QC", postal: "J4K 2T5", country: "Canada",
};

test("commande, livraison et stock", async t => {
  const db = await PGlite.create({ extensions: { pgcrypto } });
  t.after(() => db.close());
  // Le strict minimum de ce que Supabase fournit autour du schéma public.
  await db.exec(`
    create role anon; create role authenticated; create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key, email text, raw_user_meta_data jsonb default '{}');
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
    grant usage on schema auth to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
  `);
  // Deux passages : les scripts doivent rester réexécutables sur une base existante.
  for (let pass = 0; pass < 2; pass++) {
    for (const file of ["schema.sql", "order-management.sql", "admin-messages.sql", "customer-inbox.sql", "profile-address.sql", "product-photos.sql", "payment-methods.sql", "customer-cancel.sql"]) {
      await db.exec(sql(file));
    }
  }
  await db.query("insert into auth.users values ($1, 'admin@example.com', '{}'), ($2, 'ana@example.com', $3)", [admin, client, {
    full_name: "Ana Roy", phone: customer.phone, address: customer.address, city: customer.city, province: "QC", postal_code: customer.postal,
  }]);
  await db.query("insert into admin_users (user_id) values ($1)", [admin]);
  const { rows: [photos] } = await db.query("select count(*)::int as n from products where image like '%-1.jpg' and image_2 like '%-2.jpg' and image_bag like '%-3.jpg' and category <> 'Kits d''urgence'");
  assert.equal(photos.n, 7);
  await db.exec("update products set stock = 10 where id in ('tilapia', 'cotisse')");

  const as = async (role, uid, query, params) => {
    await db.exec(`set test.uid = '${uid}'; set role ${role}`);
    try { return (await db.query(query, params)).rows; } finally { await db.exec("reset role"); }
  };
  const setFee = (uid, fee) => as("authenticated", uid, "update shop_settings set delivery_fee = $1 where id = 1 returning delivery_fee", [fee]);
  const setStatus = status => as("authenticated", admin, "update orders set status = $1", [status]);
  const stock = async id => (await db.query("select stock from products where id = $1", [id])).rows[0].stock;
  const place = items => as("authenticated", client, "select place_order($1, $2) as reference", [customer, JSON.stringify(items)]);

  assert.equal((await setFee(client, 0)).length, 0, "un client ne peut pas changer les frais");
  await assert.rejects(setFee(admin, -1));
  assert.equal((await setFee(admin, 7.5)).length, 1);
  assert.equal((await as("anon", "", "select delivery_fee from shop_settings"))[0].delivery_fee, "7.50");

  // Le même article sur deux lignes doit être compté en entier.
  const [{ reference }] = await place([{ id: "tilapia", quantity: 2 }, { id: "tilapia", quantity: 1 }, { id: "cotisse", quantity: 1 }]);
  assert.equal(reference, "SF-CA-000001");
  const [order] = (await db.query("select total, delivery_fee from orders")).rows;
  assert.deepEqual(order, { total: "53.50", delivery_fee: "7.50" }); // 3 × 11 + 13 + 7,50
  assert.equal(await stock("tilapia"), 7);

  // Paiement choisi après la commande
  const pay = (uid, method, ref = reference) => as("authenticated", uid, "select choose_payment_method($1, $2) as result", [ref, method]);
  const setInterac = (uid, email) => as("authenticated", uid, "update shop_settings set interac_email = $1 where id = 1 returning interac_email", [email]);
  await assert.rejects(pay(client, "Virement Interac"), /pas disponible/, "Interac reste fermé sans adresse");
  assert.equal((await setInterac(client, "voleur@example.com")).length, 0, "un client ne peut pas changer l’adresse Interac");
  await assert.rejects(setInterac(admin, "pas une adresse"));
  await setInterac(admin, "paie@example.com");
  await assert.rejects(as("anon", "", "select interac_email from shop_settings"), /permission denied/);
  await assert.rejects(as("anon", "", "select choose_payment_method($1, 'Virement Interac')", [reference]), /permission denied/);
  assert.deepEqual((await pay(client, "Virement Interac"))[0].result, { total: 53.5, interac_email: "paie@example.com" });
  await assert.rejects(pay(admin, "Comptant à la livraison"), /introuvable/, "seul le client de la commande choisit");
  await assert.rejects(pay(client, "Bitcoin"), /invalide/);
  assert.deepEqual((await pay(client, "Comptant à la livraison"))[0].result, { total: 53.5, interac_email: "" });
  await as("authenticated", admin, "update orders set payment_status = 'Payée'");
  await assert.rejects(pay(client, "Virement Interac"), /déjà payée/);
  assert.equal((await as("authenticated", client, "update orders set payment_status = 'À payer' returning id")).length, 0, "un client ne change pas l’état du paiement");
  assert.equal((await db.query("select payment_method from orders")).rows[0].payment_method, "Comptant à la livraison");

  await setFee(admin, 20);
  await setStatus("Annulée");
  await setStatus("Annulée");
  assert.equal(await stock("tilapia"), 10, "une seule remise en stock");
  assert.equal(await stock("cotisse"), 10);
  await setStatus("En préparation");
  assert.equal(await stock("tilapia"), 7);
  assert.equal((await db.query("select total from orders")).rows[0].total, "53.50", "le nouveau tarif ne change pas une ancienne commande");

  await setStatus("Annulée");
  await db.exec("update products set stock = 1 where id = 'tilapia'");
  await assert.rejects(setStatus("En attente"), /Stock insuffisant/);
  assert.equal(await stock("cotisse"), 10, "aucun retrait partiel");

  // Commande annulée avant cette mise à jour : son stock n’avait jamais été remis.
  await db.exec("update orders set stock_restored = false");
  await setStatus("En attente");
  assert.equal(await stock("tilapia"), 1);

  // Annulation et suppression par le client
  await db.exec("update products set stock = 10 where id = 'tilapia'");
  await place([{ id: "tilapia", quantity: 4 }]);
  const { rows: [{ id: second }] } = await db.query("select id from orders order by order_number desc limit 1");
  const call = (uid, name, role = "authenticated") => as(role, uid, `select ${name}($1)`, [second]);
  assert.equal(await stock("tilapia"), 6);
  await assert.rejects(call("", "cancel_my_order", "anon"), /permission denied/);
  await assert.rejects(call(admin, "cancel_my_order"), /ne peut plus/, "seul le client de la commande annule");
  await assert.rejects(call(client, "hide_my_order"), /annulée/, "une commande en cours reste visible");
  for (const change of ["status = 'En préparation'", "payment_status = 'Payée'"]) {
    await db.query(`update orders set ${change} where id = $1`, [second]);
    await assert.rejects(call(client, "cancel_my_order"), /ne peut plus/);
    await db.query("update orders set status = 'En attente', payment_status = 'À payer' where id = $1", [second]);
  }
  await call(client, "cancel_my_order");
  assert.equal(await stock("tilapia"), 10);
  await assert.rejects(call(client, "cancel_my_order"), /ne peut plus/, "pas de double remise en stock");
  assert.equal(await stock("tilapia"), 10);
  await assert.rejects(call(admin, "hide_my_order"), /annulée/);
  await call(client, "hide_my_order");
  assert.deepEqual((await as("authenticated", admin, "select status, hidden_by_customer from orders where id = $1", [second]))[0], { status: "Annulée", hidden_by_customer: true });

  // admin-messages.sql ne doit pas affaiblir la validation du profil.
  await db.query("update profiles set full_name = 'Nom choisi' where id = $1", [client]);
  await db.exec(sql("schema.sql"));
  await db.query("update auth.users set raw_user_meta_data = raw_user_meta_data || '{\"full_name\":\"Nom Google\"}' where id = $1", [client]);
  assert.equal((await db.query("select full_name from profiles where id = $1", [client])).rows[0].full_name, "Nom choisi", "le nom choisi par le client est conservé");

  await db.query("update profiles set address = '' where id = $1", [client]);
  await assert.rejects(place([{ id: "cotisse", quantity: 1 }]), /adresse canadienne/);
});
