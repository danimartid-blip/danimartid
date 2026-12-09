// Sección TEMPORAL de Navidad: la página navidad.html y la tarjeta del Dashboard.
//
// Es de quita y pon: lee y escribe SOLO la pestaña de Navidad de la planilla
// (APP_CONFIG.NAVIDAD.pestana) y LEE Movimientos sin escribir nunca ahí. No usa
// ni cambia nada de calculo.js / dashboard.js: Liquidez, presupuesto y
// conciliación siguen igual. Si la pestaña no existe o la sección está apagada,
// la tarjeta simplemente no aparece.
//
// Para retirarla: APP_CONFIG.NAVIDAD.activa = false (o esperar a que pase
// `hasta`) y borrar la pestaña. Limpieza opcional: borrar este archivo,
// navidad.html, su <script> en index.html y el bloque "Navidad" de styles.css.
window.Navidad = (() => {
  const cfg = () => window.APP_CONFIG.NAVIDAD;
  const FILA_INI = 7; // la fila 6 son los encabezados
  const FILA_FIN = 60; // la fórmula de B2 suma C7:C60

  // Misma regla que la fórmula de B3 en la pestaña:
  // - Gasto cuyo Detalle EMPIEZA con "Navidad -" y que no es de la categoría
  //   Ahorro (el ahorro mensual "Ahorro/Navidad" no es un regalo).
  // - Menos los Ingreso "Navidad - Cobro..." (lo que te devuelven).
  // - Solo de julio 2026 a junio 2027: deja fuera las Navidades de años
  //   anteriores y deja dentro las cuotas que caen en 2027.
  // Los Ingreso "Navidad - abono con ahorro…" NO restan: son plata de tu ahorro.
  const RE_NAVIDAD = /^\s*navidad\s*-/i;
  const RE_COBRO = /^\s*navidad\s*-\s*cobro/i;
  const VENTANA = [202607, 202706];

  const str = (v) => (v == null ? "" : String(v)).trim();
  const num = (v) => {
    if (typeof v === "number") return v;
    const n = Number(str(v).replace(/\./g, "").replace(",", "."));
    return isNaN(n) ? 0 : n;
  };
  const clp = (n) => (n < 0 ? "-" : "") + "$" + Math.round(Math.abs(n)).toLocaleString("es-CL");
  const esc = (s) =>
    str(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const esComprado = (it) => /^comprad/i.test(it.estado);
  const rango = (a1) => `'${cfg().pestana}'!${a1}`;

  /** Fecha de Movimientos como DD-MM. Viene como texto "2026-11-23"; si alguna
   * quedó como número de serie de Sheets, también se entiende. */
  function fechaCorta(v) {
    if (typeof v === "number") {
      const d = new Date(Date.UTC(1899, 11, 30) + v * 86400000);
      return d.toISOString().slice(8, 10) + "-" + d.toISOString().slice(5, 7);
    }
    const m = str(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}-${m[2]}` : str(v);
  }

  async function leerPestana() {
    const rows = await window.SheetsApi.readRangeRaw(rango(`A1:F${FILA_FIN}`));
    const celda = (f) => rows[f - 1]?.[1];
    const resumen = {
      presupuesto: num(celda(2)),
      gasto: num(celda(3)),
      falta: num(celda(4)),
      // Si alguien rompe la fórmula, llega texto ("#ERROR!") y se recalcula aquí.
      formulaOk: [2, 3, 4].every((f) => typeof celda(f) === "number"),
    };
    const items = [];
    for (let f = FILA_INI; f <= FILA_FIN; f++) {
      const r = rows[f - 1] || [];
      if (!str(r[0]) && !str(r[1])) continue;
      items.push({
        fila: f,
        para: str(r[0]),
        regalo: str(r[1]),
        presupuesto: num(r[2]),
        gastado: str(r[3]) === "" ? null : num(r[3]),
        estado: str(r[4]) || "Pendiente",
        nota: str(r[5]),
      });
    }
    return { resumen, items };
  }

  async function leerCompras() {
    const rows = await window.SheetsApi.readRangeRaw("Movimientos!A2:K");
    const out = [];
    rows.forEach((r, i) => {
      const detalle = str(r[9]);
      if (!RE_NAVIDAD.test(detalle)) return;
      const k = num(r[1]) * 100 + num(r[2]);
      if (k < VENTANA[0] || k > VENTANA[1]) return;
      const tipo = str(r[3]);
      let clase;
      if (tipo === "Gasto") {
        if (str(r[4]).toLowerCase() === "ahorro") return;
        clase = "compra";
      } else if (tipo === "Ingreso") {
        clase = RE_COBRO.test(detalle) ? "cobro" : "ahorro";
      } else return;
      out.push({
        fila: i + 2,
        fecha: r[0],
        orden: k * 100 + Number(fechaCorta(r[0]).slice(0, 2) || 0),
        subcategoria: str(r[5]),
        medio: str(r[6]),
        estado: str(r[7]),
        monto: num(r[8]),
        detalle,
        clase,
      });
    });
    return out.sort((a, b) => b.orden - a.orden || b.fila - a.fila);
  }

  function gastoReal(compras) {
    let g = 0;
    for (const c of compras) {
      if (c.clase === "compra") g += -c.monto;
      else if (c.clase === "cobro") g -= c.monto;
    }
    return g;
  }

  /** Escribe una fila de la lista, comprobando antes que siga siendo la misma
   * (por si se editó la planilla desde otro lado mientras la pantalla estaba
   * abierta). `esperadoPara` = lo que debería decir la columna A ("" si es
   * una fila nueva). */
  async function escribirFila(fila, esperadoPara, valores) {
    const actual = (await window.SheetsApi.readRangeRaw(rango(`A${fila}:B${fila}`)))[0] || [];
    if (str(actual[0]) !== str(esperadoPara) || (!esperadoPara && str(actual[1]))) {
      throw new Error("Esa fila cambió en la planilla. Recarga y vuelve a intentar.");
    }
    await window.SheetsApi.updateRange(rango(`A${fila}:F${fila}`), [valores], "RAW");
  }

  // ---------------------------------------------------------------- tarjeta

  async function montarTarjeta() {
    const dash = document.getElementById("dashboard");
    if (!dash || typeof window.navidadActiva !== "function" || !window.navidadActiva()) return;
    if (!window.SheetsAuth?.isLoggedIn()) return;
    try {
      const { resumen, items } = await leerPestana();
      let { presupuesto, gasto } = resumen;
      if (!resumen.formulaOk) {
        presupuesto = items.reduce((s, it) => s + it.presupuesto, 0);
        gasto = gastoReal(await leerCompras());
      }
      const falta = presupuesto - gasto;
      const comprados = items.filter(esComprado).length;
      const a = document.createElement("a");
      a.href = "navidad.html";
      a.className = "card nv-tarjeta";
      a.innerHTML = `
        <div class="nv-tarjeta-txt">
          <span class="stat-label">Navidad</span>
          <div class="nv-tarjeta-num">${falta >= 0 ? `Te quedan ${clp(falta)}` : `Te pasaste ${clp(-falta)}`}</div>
          <div class="nv-tarjeta-pie">${clp(gasto)} de ${clp(presupuesto)} · ${comprados} de ${items.length} regalos listos</div>
        </div>
        <span class="nv-tarjeta-ir" aria-hidden="true">›</span>`;
      const hero = dash.querySelector(".card-hero");
      if (hero) hero.after(a);
      else dash.prepend(a);
    } catch (err) {
      console.warn("Navidad: la tarjeta no se muestra", err);
    }
  }

  // ----------------------------------------------------------------- página

  let estado = { resumen: null, items: [], compras: [] };
  const $ = (id) => document.getElementById(id);

  function toast(msg, error = false) {
    const t = $("toast");
    t.textContent = msg;
    t.className = "toast show" + (error ? " error" : "");
    setTimeout(() => (t.className = "toast"), 2400);
  }

  function renderResumen() {
    const { resumen, items, compras } = estado;
    const presupuesto = resumen.formulaOk ? resumen.presupuesto : items.reduce((s, it) => s + it.presupuesto, 0);
    const gasto = resumen.formulaOk ? resumen.gasto : gastoReal(compras);
    const falta = presupuesto - gasto;
    $("nvPresupuesto").textContent = clp(presupuesto);
    $("nvGasto").textContent = clp(gasto);
    $("nvFalta").textContent = clp(falta);
    $("nvFalta").className = "stat-value nv-falta " + (falta < 0 ? "expense" : "income");
    const pct = presupuesto > 0 ? Math.min(100, Math.max(0, (gasto / presupuesto) * 100)) : 0;
    $("nvBarra").style.width = pct + "%";
    $("nvBarra").classList.toggle("nv-pasado", falta < 0);

    const enLista = items.reduce((s, it) => s + (it.gastado || 0), 0);
    const sinAsignar = gasto - enLista;
    const conAhorro = compras.filter((c) => c.clase === "ahorro").reduce((s, c) => s + c.monto, 0);
    const lineas = [];
    if (Math.round(sinAsignar) !== 0) {
      lineas.push(
        sinAsignar > 0
          ? `<b>${clp(sinAsignar)}</b> del gasto real todavía no está repartido en la lista (compras que aún no dices para quién son).`
          : `La lista suma ${clp(-sinAsignar)} más que el gasto real: revisa si anotaste un "Gastado" de una compra sin "Navidad -" en el detalle.`
      );
    }
    if (conAhorro) lineas.push(`${clp(conAhorro)} los pagaste con tu ahorro Navidad (no restan al gasto real).`);
    if (!resumen.formulaOk) lineas.push("Las fórmulas de la pestaña no respondieron: estos números los calculó la app con la misma regla.");
    $("nvNotas").innerHTML = lineas.map((l) => `<p>${l}</p>`).join("");
  }

  function renderLista() {
    const cont = $("nvLista");
    const { items } = estado;
    const comprados = items.filter(esComprado).length;
    $("nvListaPie").textContent = items.length ? `${comprados} de ${items.length} listos` : "";
    if (!items.length) {
      cont.innerHTML = '<p class="nv-vacio">Todavía no hay nadie en la lista.</p>';
      return;
    }
    // Pendientes primero; dentro de cada grupo, el orden de la planilla.
    const orden = [...items].sort((a, b) => esComprado(a) - esComprado(b) || a.fila - b.fila);
    cont.innerHTML = orden
      .map((it) => {
        const ok = esComprado(it);
        const montos =
          it.gastado != null
            ? `${clp(it.gastado)} <span class="nv-de">de ${clp(it.presupuesto)}</span>`
            : clp(it.presupuesto);
        const pasado = it.gastado != null && it.gastado > it.presupuesto;
        return `
        <div class="nv-item${ok ? " nv-ok" : ""}" data-fila="${it.fila}">
          <button type="button" class="nv-check" data-check="${it.fila}" aria-label="${ok ? "Desmarcar" : "Marcar comprado"}">${ok ? "✓" : ""}</button>
          <button type="button" class="nv-cuerpo" data-editar="${it.fila}">
            <span class="nv-para">${esc(it.para)}</span>
            <span class="nv-regalo">${esc(it.regalo) || '<i>regalo por definir</i>'}${it.nota ? ` · ${esc(it.nota)}` : ""}</span>
          </button>
          <span class="nv-monto${pasado ? " expense" : ""}">${montos}</span>
        </div>
        <div class="nv-form" id="nvForm-${it.fila}" hidden></div>`;
      })
      .join("");
  }

  function renderCompras() {
    const cont = $("nvCompras");
    const { compras } = estado;
    if (!compras.length) {
      cont.innerHTML = '<p class="nv-vacio">Aún no hay movimientos con "Navidad -" en el detalle.</p>';
      return;
    }
    cont.innerHTML = compras
      .map((c) => {
        const texto = c.detalle.replace(RE_NAVIDAD, "").trim() || c.detalle;
        let monto, badge = "";
        if (c.clase === "compra") monto = `<span class="expense">${clp(c.monto)}</span>`;
        else if (c.clase === "cobro") {
          monto = `<span class="income">+${clp(c.monto)}</span>`;
          badge = `<span class="badge badge-good">${c.estado === "Por pagar" ? "te devuelven" : "te devolvieron"}</span>`;
        } else {
          monto = `<span class="nv-gris">+${clp(c.monto)}</span>`;
          badge = '<span class="badge badge-muted">con ahorro</span>';
        }
        return `
        <div class="nv-compra">
          <div>
            <div class="nv-compra-txt">${esc(texto)} ${badge}</div>
            <div class="nv-compra-meta">${fechaCorta(c.fecha)} · ${esc(c.subcategoria)} · ${esc(c.medio)}</div>
          </div>
          <div class="nv-compra-monto">${monto}</div>
        </div>`;
      })
      .join("");
  }

  function render() {
    renderResumen();
    renderLista();
    renderCompras();
  }

  function cerrarFormularios() {
    document.querySelectorAll(".nv-form").forEach((f) => {
      f.hidden = true;
      f.innerHTML = "";
    });
  }

  /** Mini formulario al tocar el círculo de un ítem pendiente. */
  function abrirMarcar(it) {
    cerrarFormularios();
    const f = $(`nvForm-${it.fila}`);
    f.innerHTML = `
      <label for="nvCosto-${it.fila}">¿Cuánto costó? (opcional)</label>
      <div class="nv-fila-form">
        <input type="number" inputmode="numeric" id="nvCosto-${it.fila}" placeholder="${it.presupuesto || ""}" value="${it.gastado ?? ""}">
        <button type="button" class="btn-secondary" data-accion="comprado">Comprado ✓</button>
      </div>`;
    f.hidden = false;
    $(`nvCosto-${it.fila}`).focus();
    f.querySelector('[data-accion="comprado"]').addEventListener("click", async () => {
      const v = $(`nvCosto-${it.fila}`).value;
      const gastado = v === "" ? it.gastado ?? "" : Number(v);
      await guardar(it, { ...it, gastado, estado: "Comprado" }, "Marcado como comprado ✓");
    });
  }

  function abrirEditar(it) {
    cerrarFormularios();
    const f = $(`nvForm-${it.fila}`);
    const id = (c) => `nv${c}-${it.fila}`;
    f.innerHTML = `
      <label for="${id("Para")}">Para</label>
      <input id="${id("Para")}" value="${esc(it.para)}">
      <label for="${id("Regalo")}">Regalo</label>
      <input id="${id("Regalo")}" value="${esc(it.regalo)}" placeholder="Por definir">
      <div class="grid-2">
        <div><label for="${id("Ppto")}">Presupuesto</label>
          <input type="number" inputmode="numeric" id="${id("Ppto")}" value="${it.presupuesto || ""}"></div>
        <div><label for="${id("Gastado")}">Gastado</label>
          <input type="number" inputmode="numeric" id="${id("Gastado")}" value="${it.gastado ?? ""}"></div>
      </div>
      <label for="${id("Nota")}">Nota</label>
      <input id="${id("Nota")}" value="${esc(it.nota)}">
      <div class="nv-fila-form nv-botones">
        <button type="button" class="btn-secondary" data-accion="guardar">Guardar</button>
        <button type="button" class="btn-secondary" data-accion="estado">${esComprado(it) ? "Volver a pendiente" : "Marcar comprado"}</button>
        <button type="button" class="btn-secondary nv-quitar" data-accion="quitar">Quitar</button>
      </div>`;
    f.hidden = false;
    const leer = () => ({
      ...it,
      para: str($(id("Para")).value),
      regalo: str($(id("Regalo")).value),
      presupuesto: Number($(id("Ppto")).value) || 0,
      gastado: $(id("Gastado")).value === "" ? "" : Number($(id("Gastado")).value),
      nota: str($(id("Nota")).value),
    });
    f.querySelector('[data-accion="guardar"]').addEventListener("click", () => {
      const nuevo = leer();
      if (!nuevo.para) return toast("Falta para quién es", true);
      guardar(it, nuevo, "Guardado ✓");
    });
    f.querySelector('[data-accion="estado"]').addEventListener("click", () => {
      const nuevo = { ...leer(), estado: esComprado(it) ? "Pendiente" : "Comprado" };
      if (!nuevo.para) return toast("Falta para quién es", true);
      guardar(it, nuevo, nuevo.estado === "Comprado" ? "Marcado como comprado ✓" : "Volvió a pendiente");
    });
    f.querySelector('[data-accion="quitar"]').addEventListener("click", async () => {
      if (!confirm(`¿Quitar "${it.para}${it.regalo ? " – " + it.regalo : ""}" de la lista?`)) return;
      try {
        await escribirFila(it.fila, it.para, ["", "", "", "", "", ""]);
        toast("Quitado de la lista");
        await recargar();
      } catch (err) {
        console.error(err);
        toast(err.message || "No se pudo quitar", true);
      }
    });
  }

  async function guardar(anterior, nuevo, mensaje) {
    try {
      await escribirFila(anterior.fila, anterior.para, [
        nuevo.para,
        nuevo.regalo,
        nuevo.presupuesto,
        nuevo.gastado ?? "",
        nuevo.estado,
        nuevo.nota,
      ]);
      toast(mensaje);
      await recargar();
    } catch (err) {
      console.error(err);
      toast(err.message || "No se pudo guardar", true);
    }
  }

  async function agregar() {
    const para = str($("nvNuevoPara").value);
    const regalo = str($("nvNuevoRegalo").value);
    const presupuesto = Number($("nvNuevoPpto").value) || 0;
    if (!para) return toast("Escribe para quién es", true);
    const ocupadas = new Set(estado.items.map((it) => it.fila));
    let fila = null;
    for (let f = FILA_INI; f <= FILA_FIN; f++) if (!ocupadas.has(f)) { fila = f; break; }
    if (!fila) return toast(`La lista llegó a la fila ${FILA_FIN}: agrega filas en la planilla`, true);
    const btn = $("nvAgregarBtn");
    btn.disabled = true;
    try {
      await escribirFila(fila, "", [para, regalo, presupuesto, "", "Pendiente", ""]);
      $("nvNuevoPara").value = $("nvNuevoRegalo").value = $("nvNuevoPpto").value = "";
      $("nvNuevo").hidden = true;
      toast(`${para} agregado ✓`);
      await recargar();
    } catch (err) {
      console.error(err);
      toast(err.message || "No se pudo agregar", true);
    } finally {
      btn.disabled = false;
    }
  }

  async function recargar() {
    const [pestana, compras] = await Promise.all([leerPestana(), leerCompras()]);
    estado = { ...pestana, compras };
    render();
  }

  async function initPagina() {
    if (!window.SheetsAuth.requireAuthOrRedirect()) return;
    const n = cfg();
    $("nvTitulo").textContent = n?.pestana || "Navidad";
    if (typeof window.navidadActiva !== "function" || !window.navidadActiva()) {
      $("nvApagada").hidden = false;
      return;
    }
    $("loadingSkeleton").hidden = false;
    try {
      await recargar();
      $("content").hidden = false;
    } catch (err) {
      console.error(err);
      $("nvApagada").hidden = false;
      $("nvApagada").textContent = `No pude leer la pestaña "${n.pestana}". ¿La borraste o le cambiaste el nombre?`;
    } finally {
      $("loadingSkeleton").hidden = true;
    }

    $("nvLista").addEventListener("click", (e) => {
      const check = e.target.closest("[data-check]");
      const editar = e.target.closest("[data-editar]");
      const fila = Number((check || editar)?.dataset.check || (check || editar)?.dataset.editar);
      const it = estado.items.find((x) => x.fila === fila);
      if (!it) return;
      const form = $(`nvForm-${fila}`);
      if (!form.hidden) return cerrarFormularios(); // segundo toque: cerrar
      if (check) {
        if (esComprado(it)) guardar(it, { ...it, estado: "Pendiente" }, "Volvió a pendiente");
        else abrirMarcar(it);
      } else abrirEditar(it);
    });
    $("nvAbrirNuevo").addEventListener("click", () => {
      $("nvNuevo").hidden = !$("nvNuevo").hidden;
      if (!$("nvNuevo").hidden) $("nvNuevoPara").focus();
    });
    $("nvAgregarBtn").addEventListener("click", agregar);
  }

  if (document.getElementById("navidadPage")) initPagina();
  else if (document.getElementById("dashboard")) montarTarjeta();

  return { leerPestana, leerCompras, gastoReal };
})();
