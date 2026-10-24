/**
 * Boutik-Vinker — journal Google Sheets.
 *
 * The sheet stores the same operation log as the app (src/domain/reduce.ts).
 * LockService serializes concurrent caisse writes. Operation ids are idempotent:
 * a retried push does not create a second sale.
 *
 * Deploy: Deploy > New deployment > Web app.
 * Execute as: Me. Who has access: Anyone.
 * Use the URL that ends in /exec. Paste it in the app's Réglages.
 * The client posts JSON with Content-Type text/plain to avoid CORS preflight.
 *
 * Views (Produits, Ventes, …) are rebuilt from the log so the sheet stays readable.
 * The log itself is the source of truth.
 */

var OPERATION_HEADERS = ["id", "seq", "type", "payload", "createdAt", "deviceId", "receivedAt"];

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("Boutik-Vinker")
    .addItem("Initialiser les feuilles", "setup")
    .addItem("Reconstruire les vues", "rebuildViews")
    .addToUi();
}

function setup() {
  var ss = SpreadsheetApp.getActive();
  ensureSheet_(ss, "Operations", OPERATION_HEADERS);
  rebuildViews();
}

function doGet() {
  return json_({ ok: true, service: "boutik-vinker", version: 1 });
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(30000);
  } catch (err) {
    return json_({ ok: false, error: "Une autre caisse écrit dans le classeur. Réessayez." });
  }
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return json_({ ok: false, error: "Requête vide." });
    }
    var body = JSON.parse(e.postData.contents);
    if (body.action === "push") return json_(pushOps_(body.operations || []));
    if (body.action === "pull") return json_(pullOps_(Number(body.sinceSeq) || 0));
    return json_({ ok: false, error: "Action inconnue." });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    lock.releaseLock();
  }
}

function pushOps_(incoming) {
  var sheet = operationsSheet_();
  var existing = readOperations_(sheet);
  var byId = {};
  existing.forEach(function (op) {
    byId[op.id] = op;
  });
  var results = [];
  var fresh = [];
  var maxSeq = 0;
  existing.forEach(function (op) {
    if (op.seq > maxSeq) maxSeq = op.seq;
  });
  incoming
    .slice()
    .sort(compareOps_)
    .forEach(function (op) {
      if (!op || !op.id || !op.type || !op.createdAt) {
        throw new Error("Opération incomplète.");
      }
      if (byId[op.id]) {
        results.push({ id: op.id, status: "duplicate", seq: byId[op.id].seq });
        return;
      }
      maxSeq += 1;
      var stored = {
        id: String(op.id),
        seq: maxSeq,
        type: String(op.type),
        payload: op.payload,
        createdAt: String(op.createdAt),
        deviceId: String(op.deviceId || ""),
        receivedAt: new Date().toISOString(),
      };
      byId[stored.id] = stored;
      existing.push(stored);
      fresh.push(stored);
      results.push({ id: stored.id, status: "applied", seq: stored.seq });
    });
  if (fresh.length) {
    var rows = fresh.map(operationRow_);
    sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, OPERATION_HEADERS.length).setValues(rows);
    rebuildFrom_(existing);
  }
  return { ok: true, results: results };
}

function pullOps_(sinceSeq) {
  var existing = readOperations_(operationsSheet_());
  var operations = existing
    .filter(function (op) {
      return op.seq > sinceSeq;
    })
    .map(function (op) {
      return {
        id: op.id,
        seq: op.seq,
        type: op.type,
        payload: op.payload,
        createdAt: op.createdAt,
        deviceId: op.deviceId,
      };
    });
  var lastSeq = 0;
  existing.forEach(function (op) {
    if (op.seq > lastSeq) lastSeq = op.seq;
  });
  return { ok: true, operations: operations, lastSeq: lastSeq };
}

function rebuildViews() {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    rebuildFrom_(readOperations_(operationsSheet_()));
  } finally {
    lock.releaseLock();
  }
}

function rebuildFrom_(operations) {
  var state = reduceAll_(operations);
  var ss = SpreadsheetApp.getActive();
  writeSheet_(ss, "Produits", ["id", "nom", "categorie", "code_barres", "unite_base", "seuil", "stock", "cump", "unites_json", "archive", "maj"], Object.keys(state.products).map(function (id) {
    var product = state.products[id];
    return [product.id, product.name, product.category, product.barcode, product.baseUnitName, product.lowStockThreshold, product.stockBase, roundMoney_(product.avgCost), JSON.stringify(product.units), product.archived ? "oui" : "non", product.updatedAt];
  }));
  writeSheet_(ss, "Ventes", ["id", "date", "vendeur_id", "vendeur", "paiement", "client", "total", "cout", "benefice", "lignes_json"], Object.keys(state.sales).map(function (id) {
    var sale = state.sales[id];
    return [sale.id, sale.createdAt, sale.sellerId, sale.sellerName, sale.paymentMethod, sale.customerName || "", sale.total, sale.cost, sale.profit, JSON.stringify(sale.lines)];
  }));
  writeSheet_(ss, "Entrees", ["id", "date_saisie", "date", "produit", "fournisseur", "unite", "quantite", "quantite_base", "cout_unitaire", "cout_total", "peremption", "vendeur"], Object.keys(state.stockEntries).map(function (id) {
    var entry = state.stockEntries[id];
    return [entry.id, entry.createdAt, entry.businessDate, entry.productName, entry.supplierName, entry.unitName, entry.quantity, entry.baseQuantity, entry.purchaseCost, roundMoney_(entry.totalCost), entry.expiryDate || "", entry.sellerName];
  }));
  writeSheet_(ss, "Clients", ["id", "nom", "telephone", "note", "solde", "archive", "maj"], Object.keys(state.customers).map(function (id) {
    var customer = state.customers[id];
    return [customer.id, customer.name, customer.phone, customer.note, customerBalance_(state, customer.id), customer.archived ? "oui" : "non", customer.updatedAt];
  }));
  writeSheet_(ss, "Reglements", ["id", "date", "client", "montant", "paiement", "vendeur"], Object.keys(state.repayments).map(function (id) {
    var repayment = state.repayments[id];
    return [repayment.id, repayment.createdAt, repayment.customerName, repayment.amount, repayment.paymentMethod, repayment.sellerName];
  }));
  writeSheet_(ss, "Vendeurs", ["id", "nom", "pin", "role", "actif", "maj"], Object.keys(state.sellers).map(function (id) {
    var seller = state.sellers[id];
    return [seller.id, seller.name, seller.pin, seller.role, seller.active ? "oui" : "non", seller.updatedAt];
  }));
  var settings = state.settings;
  writeSheet_(ss, "Reglages", ["cle", "valeur"], settings ? [
    ["boutique", settings.storeName],
    ["credit", settings.creditEnabled ? "oui" : "non"],
    ["alerte_peremption_jours", String(settings.expiryAlertDays)],
    ["maj", settings.updatedAt],
  ] : []);
}

function reduceAll_(operations) {
  var sorted = operations.slice().sort(compareOps_);
  var state = {
    settings: null,
    sellers: {},
    products: {},
    customers: {},
    stockEntries: {},
    sales: {},
    repayments: {},
    lots: {},
  };
  sorted.forEach(function (op) {
    if (op.type === "settings.upsert" || op.type === "seller.upsert" || op.type === "product.upsert" || op.type === "customer.upsert") {
      applyCatalog_(state, op);
    }
  });
  sorted.forEach(function (op) {
    if (op.type === "stock.entry") applyStock_(state, op.payload);
    else if (op.type === "sale.create") applySale_(state, op.payload);
    else if (op.type === "repayment.create" && op.payload && op.payload.id && !state.repayments[op.payload.id]) {
      state.repayments[op.payload.id] = op.payload;
    }
  });
  return state;
}

function applyCatalog_(state, op) {
  var payload = op.payload;
  if (!payload) return;
  if (op.type === "settings.upsert" && payload.storeName) state.settings = payload;
  if (op.type === "seller.upsert" && payload.id) state.sellers[payload.id] = payload;
  if (op.type === "customer.upsert" && payload.id) state.customers[payload.id] = payload;
  if (op.type === "product.upsert" && payload.id && payload.units && payload.units.length) {
    var previous = state.products[payload.id];
    state.products[payload.id] = Object.assign({}, payload, {
      stockBase: previous ? previous.stockBase : 0,
      avgCost: previous ? previous.avgCost : 0,
    });
  }
}

function applyStock_(state, input) {
  if (!input || !input.id || state.stockEntries[input.id]) return;
  var baseQuantity = roundQty_(input.quantity * input.factor);
  var totalCost = input.quantity * input.purchaseCost;
  if (!(baseQuantity > 0) || !(input.purchaseCost >= 0)) return;
  var entry = Object.assign({}, input, { baseQuantity: baseQuantity, totalCost: totalCost });
  state.stockEntries[entry.id] = entry;
  var product = state.products[entry.productId];
  if (!product) return;
  var next = receiveStock_(product.stockBase, product.avgCost, baseQuantity, totalCost);
  product.stockBase = next.stockBase;
  product.avgCost = next.avgCost;
  state.lots[entry.id] = {
    id: entry.id,
    productId: entry.productId,
    expiryDate: entry.expiryDate,
    remainingBase: baseQuantity,
  };
}

function applySale_(state, input) {
  if (!input || !input.id || state.sales[input.id] || !input.lines) return;
  var lines = [];
  input.lines.forEach(function (line) {
    var baseQuantity = roundQty_(line.quantity * line.factor);
    if (!(baseQuantity > 0)) return;
    var product = state.products[line.productId];
    var avg = product ? product.avgCost : 0;
    var lineTotal = Math.round(line.quantity * line.unitPrice);
    var lineCost = product ? Math.round(baseQuantity * avg) : 0;
    if (product) {
      product.stockBase = roundQty_(product.stockBase - baseQuantity);
      consumeLots_(state, product.id, baseQuantity);
    }
    lines.push(Object.assign({}, line, { baseQuantity: baseQuantity, lineTotal: lineTotal, lineCost: lineCost }));
  });
  if (!lines.length) return;
  var total = 0;
  var cost = 0;
  lines.forEach(function (line) {
    total += line.lineTotal;
    cost += line.lineCost;
  });
  state.sales[input.id] = Object.assign({}, input, { lines: lines, total: total, cost: cost, profit: total - cost });
}

function consumeLots_(state, productId, baseQuantity) {
  var left = baseQuantity;
  var lots = Object.keys(state.lots)
    .map(function (id) {
      return state.lots[id];
    })
    .filter(function (lot) {
      return lot.productId === productId && lot.remainingBase > 0;
    })
    .sort(function (a, b) {
      if (a.expiryDate && b.expiryDate && a.expiryDate !== b.expiryDate) return a.expiryDate < b.expiryDate ? -1 : 1;
      if (a.expiryDate && !b.expiryDate) return -1;
      if (!a.expiryDate && b.expiryDate) return 1;
      return a.id < b.id ? -1 : 1;
    });
  lots.forEach(function (lot) {
    if (left <= 0) return;
    var take = Math.min(lot.remainingBase, left);
    lot.remainingBase = roundQty_(lot.remainingBase - take);
    left = roundQty_(left - take);
  });
}

function receiveStock_(stockBase, avgCost, incomingBase, incomingValue) {
  var incoming = roundQty_(incomingBase);
  var costPerBase = incomingValue / incoming;
  var newStock = roundQty_(stockBase + incoming);
  var newAvg = stockBase <= 0 ? costPerBase : (stockBase * avgCost + incomingValue) / (stockBase + incoming);
  return { stockBase: newStock, avgCost: newAvg };
}

function customerBalance_(state, customerId) {
  var balance = 0;
  Object.keys(state.sales).forEach(function (id) {
    var sale = state.sales[id];
    if (sale.paymentMethod === "credit" && sale.customerId === customerId) balance += sale.total;
  });
  Object.keys(state.repayments).forEach(function (id) {
    var repayment = state.repayments[id];
    if (repayment.customerId === customerId) balance -= repayment.amount;
  });
  return balance;
}

function roundQty_(value) {
  return Math.round((value + Number.EPSILON) * 1000) / 1000;
}

function roundMoney_(value) {
  return Math.round(value);
}

function compareOps_(a, b) {
  if (a.createdAt < b.createdAt) return -1;
  if (a.createdAt > b.createdAt) return 1;
  if (a.id < b.id) return -1;
  if (a.id > b.id) return 1;
  return 0;
}

function readOperations_(sheet) {
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  var ops = [];
  for (var row = 1; row < values.length; row += 1) {
    if (!values[row][0]) continue;
    var payload = values[row][3];
    if (typeof payload === "string" && payload) {
      try {
        payload = JSON.parse(payload);
      } catch (err) {
        payload = null;
      }
    }
    ops.push({
      id: String(values[row][0]),
      seq: Number(values[row][1]) || 0,
      type: String(values[row][2]),
      payload: payload,
      createdAt: String(values[row][4]),
      deviceId: String(values[row][5] || ""),
    });
  }
  return ops;
}

function operationRow_(op) {
  return [op.id, op.seq, op.type, JSON.stringify(op.payload), op.createdAt, op.deviceId, op.receivedAt];
}

function operationsSheet_() {
  var ss = SpreadsheetApp.getActive();
  return ensureSheet_(ss, "Operations", OPERATION_HEADERS);
}

function ensureSheet_(ss, name, headers) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight("bold");
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function writeSheet_(ss, name, headers, rows) {
  var sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  sheet.clear();
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]).setFontWeight("bold");
  sheet.setFrozenRows(1);
  if (rows.length) sheet.getRange(2, 1, rows.length, headers.length).setValues(rows);
  return sheet;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
