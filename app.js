(function(){
  "use strict";
  var $ = function(id){ return document.getElementById(id); };
  var ALIGN = 0x800, DIR = "Pengubah Training Kits";
  var APP = !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform());
  var NP = function(){ return (window.Capacitor && Capacitor.Plugins) || {}; };
  var DB = null, packs = {}, img = null, chosen = null, outBlob = null;
  var step = 1, busy = false, saved = false, DF = null;

  /* ---------- alat kecil ---------- */
  function fmt(n){
    if(n < 1024) return n + " B";
    if(n < 1048576) return (n/1024).toFixed(1).replace(".", ",") + " KB";
    return (n/1048576).toFixed(1).replace(".", ",") + " MB";
  }
  function esc(s){ var d = document.createElement("div"); d.textContent = s; return d.innerHTML; }
  function readSlice(f, a, b){ return f.slice(a, b).arrayBuffer(); }
  function tick(){ return new Promise(function(r){ setTimeout(r, 0); }); }
  function stamp(){
    var d = new Date(), p = function(n){ return String(n).padStart(2, "0"); };
    return d.getFullYear() + p(d.getMonth()+1) + p(d.getDate()) + "-" + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  }
  function ring(p){
    p = Math.max(0, Math.min(100, Math.round(p)));
    document.querySelectorAll(".ring").forEach(function(r){
      r.querySelector("b").textContent = p + "%";
      r.querySelector(".fgc").style.strokeDashoffset = String(326.7 * (1 - p/100));
    });
  }
  function say(id, text, cls){
    var m = $(id); m.className = "msg" + (cls ? " " + cls : ""); m.textContent = text; m.hidden = false;
  }

  /* ---------- tampilan ---------- */
  document.addEventListener("contextmenu", function(e){ e.preventDefault(); });
  document.addEventListener("selectstart", function(e){ e.preventDefault(); });
  try{
    var P0 = NP();
    if(P0.StatusBar){ P0.StatusBar.setBackgroundColor({color:"#5b3df5"}); P0.StatusBar.setStyle({style:"DARK"}); }
  }catch(e){}

  function go(n){
    step = n; document.body.setAttribute("data-step", n);
    window.scrollTo(0, 0); ui();
  }
  function ui(){
    document.querySelectorAll(".stepper li").forEach(function(li){
      var s = +li.dataset.s;
      li.classList.toggle("on", s === step);
      li.classList.toggle("done", s < step || (s === 4 && saved));
    });
    var mb = $("mainBtn"), bb = $("backBtn"), t = "", dis = busy;
    if(step === 1){ t = "Pilih file dt09.img"; }
    else if(step === 2){ t = chosen ? "Lanjut dengan " + chosen.name : "Pilih satu kit"; dis = dis || !chosen; }
    else if(step === 3){ t = busy ? "Sedang mem-patch…" : "Mulai patch"; }
    else { t = saved ? "Mulai lagi" : (busy ? "Menyimpan…" : "Simpan ke Documents"); }
    mb.textContent = t; mb.disabled = dis;
    bb.hidden = !(step === 2 || (step === 3 && !busy));
  }

  /* ---------- data kit ---------- */
  async function loadKits(){
    var r = await fetch("kits.json");
    DB = await r.json();
    var g = $("grid"); g.innerHTML = "";
    DB.kits.forEach(function(k){
      var b = document.createElement("button");
      b.type = "button"; b.className = "kit"; b.dataset.id = k.id;
      b.innerHTML = '<img alt="Pratinjau ' + esc(k.name) + '" src="' + k.preview + '"><b>' + esc(k.name) + "</b>";
      b.addEventListener("click", function(){
        chosen = k;
        Array.prototype.forEach.call(g.children, function(c){ c.classList.toggle("on", c === b); });
        ui();
      });
      g.appendChild(b);
    });
  }
  async function kitBlob(key){
    var m = DB.idx[key];
    if(!packs[m[0]]) packs[m[0]] = await (await fetch(DB.packs[m[0]])).blob();
    return packs[m[0]].slice(m[1], m[1] + m[2]);
  }

  /* ---------- langkah 1: pilih dt09.img ---------- */
  $("imgInput").addEventListener("change", function(e){
    var f = e.target.files[0]; e.target.value = "";
    if(f) loadImg(f);
  });
  async function loadImg(f){
    img = null; chosen = null; outBlob = null; saved = false;
    Array.prototype.forEach.call($("grid").children, function(c){ c.classList.remove("on"); });
    $("imgMsg").hidden = true;
    try{
      if(f.name.toLowerCase() !== "dt09.img") throw new Error("Nama file harus dt09.img. Pilih file yang benar.");
      var head = new DataView(await readSlice(f, 0, 8));
      if(String.fromCharCode(head.getUint8(0), head.getUint8(1), head.getUint8(2)) !== "AFS" || head.getUint8(3) !== 0)
        throw new Error("Ini bukan file game yang benar. Pilih dt09.img yang asli.");
      var n = head.getUint32(4, true);
      if(n < 1 || n > 100000) throw new Error("Isi file tidak wajar: " + n);
      var tocEnd = 8 + 8*n + 8;
      var toc = new DataView(await readSlice(f, 0, tocEnd)), ents = [];
      for(var i = 0; i < n; i++) ents.push({o: toc.getUint32(8+8*i, true), s: toc.getUint32(12+8*i, true)});
      var headerEnd = ents[0].o;
      if(headerEnd < tocEnd) throw new Error("File dt09.img ini rusak atau tidak lengkap.");
      img = {file: f, n: n, ents: ents, headerEnd: headerEnd,
             trailerOff: toc.getUint32(8+8*n, true), trailerSize: toc.getUint32(12+8*n, true)};
      go(2);
    }catch(err){
      say("imgMsg", err.message, "bad"); ui();
    }
  }

  /* ---------- langkah 3: patch ---------- */
  function prep3(){
    $("p3t").textContent = "Siap di-patch";
    $("p3s").textContent = chosen.name + " akan dipasang ke dt09.img.";
    $("runMsg").hidden = true; ring(0);
  }
  async function doPatch(){
    busy = true; outBlob = null; ui(); ring(0);
    $("p3t").textContent = "Sedang mem-patch…"; $("p3s").textContent = "Jangan tutup aplikasi sampai selesai.";
    try{
      var repl = {};
      for(var q = 0; q < chosen.entries.length; q++){
        var e0 = chosen.entries[q]; repl[e0.idx] = await kitBlob(e0.k);
      }
      var maxIdx = Math.max.apply(null, Object.keys(repl).map(Number));
      var n2 = Math.max(img.n, maxIdx + 1);
      var hdr2 = Math.max(img.headerEnd, Math.ceil((8 + 8*n2 + 8) / ALIGN) * ALIGN);
      var headerBuf = new Uint8Array(hdr2);
      headerBuf.set(new Uint8Array(await readSlice(img.file, 0, img.headerEnd)));
      var dv = new DataView(headerBuf.buffer);
      dv.setUint32(4, n2, true);
      var parts = [headerBuf], zeros = new Uint8Array(ALIGN);
      var pos = hdr2, posAt = new Array(n2), mapOff = {};
      for(var i = 0; i < n2; i++){
        var e = i < img.n ? img.ents[i] : {o: 0, s: 0};
        var src = repl[i] ? repl[i] : img.file.slice(e.o, e.o + e.s);
        var size = src.size;
        posAt[i] = pos;
        if(size && e.s) mapOff[e.o] = pos;
        dv.setUint32(8+8*i, pos, true);
        dv.setUint32(12+8*i, size, true);
        if(size) parts.push(src);
        pos += size;
        var pad = (ALIGN - (pos % ALIGN)) % ALIGN;
        if(pad){ parts.push(zeros.subarray(0, pad)); pos += pad; }
        if(i % 50 === 0){ ring(i / n2 * 100); await tick(); }
      }
      for(var j = 0; j < img.n; j++){
        var ej = img.ents[j];
        if(ej.s === 0 && !repl[j]){
          var mo = mapOff[ej.o];
          dv.setUint32(8+8*j, (mo !== undefined) ? mo : posAt[j], true);
        }
      }
      var tOld = img.trailerOff, tNew = (mapOff[tOld] !== undefined) ? mapOff[tOld] : tOld;
      dv.setUint32(8+8*n2, tNew, true);
      dv.setUint32(12+8*n2, img.trailerSize, true);
      outBlob = new Blob(parts, {type: "application/octet-stream"});
      ring(100);
      $("p4t").textContent = "Patch selesai";
      $("p4s").textContent = chosen.name + " sudah dipasang. Ukuran " + fmt(outBlob.size) + ". Tekan tombol di bawah untuk menyimpan.";
      $("saveMsg").hidden = true; ring(0);
      busy = false; go(4);
    }catch(err){
      busy = false; say("runMsg", "Gagal: " + err.message, "bad");
      $("p3t").textContent = "Patch gagal"; $("p3s").textContent = "Coba lagi atau pilih kit lain."; ui();
    }
  }

  /* ---------- langkah 4: simpan ke Documents/Pengubah Training Kits ---------- */
  function rdB64(b){
    return new Promise(function(res, rej){
      var r = new FileReader();
      r.onload = function(){ var s = r.result; res(s.slice(s.indexOf(",") + 1)); };
      r.onerror = function(){ rej(r.error || new Error("Gagal membaca data")); };
      r.readAsDataURL(b);
    });
  }
  async function dfWrite(blob, path, onp){
    var CH = 3 * 1048576, n = blob.size;
    if(!n){ await DF.write({path: path, data: "", append: false}); onp && onp(1); return; }
    for(var o = 0; o < n; o += CH){
      await DF.write({path: path, data: await rdB64(blob.slice(o, o + CH)), append: o > 0});
      onp && onp(Math.min(o + CH, n) / n);
    }
  }
  async function saveOut(blob, name, onp){
    var tmp = ".tmp-" + name;
    onp(0.05);
    try{
      if((await DF.stat({path: name})).exists){
        var bk = name.replace(/(\.[^.]*)?$/, function(x){ return "_" + stamp() + (x || ""); });
        await DF.copy({from: name, to: bk});
      }
    }catch(e){}
    onp(0.1);
    await dfWrite(blob, tmp, function(q){ onp(0.1 + q * 0.88); });
    await DF.rename({from: tmp, to: name});
    onp(1);
  }
  async function doSave(){
    busy = true; ui(); ring(0); $("saveMsg").hidden = true;
    $("p4t").textContent = "Menyimpan…"; $("p4s").textContent = "Jangan tutup aplikasi sampai selesai.";
    try{
      if(APP){
        DF = NP().DatFiles;
        if(!DF || !(await DF.access()).granted) throw new Error("Izin penyimpanan belum aktif.");
        await saveOut(outBlob, img.file.name, function(p){ ring(p * 100); });
        say("saveMsg", "Tersimpan di Documents/" + DIR + "/" + img.file.name, "ok");
      }else{
        var a = document.createElement("a");
        a.href = URL.createObjectURL(outBlob); a.download = img.file.name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function(){ URL.revokeObjectURL(a.href); }, 8000);
        ring(100); say("saveMsg", "Unduhan dimulai. Cek folder Download.", "ok");
      }
      saved = true;
      $("p4t").textContent = "Berhasil disimpan"; $("p4s").textContent = "File sudah ada di penyimpanan HP Anda.";
    }catch(err){
      $("p4t").textContent = "Patch selesai"; $("p4s").textContent = "Tekan tombol di bawah untuk mencoba menyimpan lagi.";
      say("saveMsg", "Gagal menyimpan: " + (err && err.message || err), "bad");
    }
    busy = false; ui();
  }
  function resetAll(){
    img = null; chosen = null; outBlob = null; saved = false; busy = false;
    Array.prototype.forEach.call($("grid").children, function(c){ c.classList.remove("on"); });
    $("imgMsg").hidden = true; $("saveMsg").hidden = true; $("runMsg").hidden = true;
    ring(0); go(1);
  }

  /* ---------- tombol bawah ---------- */
  $("mainBtn").addEventListener("click", function(){
    if(busy) return;
    if(step === 1) $("imgInput").click();
    else if(step === 2){ if(chosen){ prep3(); go(3); } }
    else if(step === 3) doPatch();
    else if(saved) resetAll();
    else doSave();
  });
  $("backBtn").addEventListener("click", function(){ if(!busy && step > 1) go(step - 1); });

  /* ---------- izin penyimpanan saat masuk ---------- */
  if(APP){
    var gate = $("gate"), D0 = NP().DatFiles, tm = null;
    if(D0){
      gate.hidden = false;
      var chk = async function(){
        try{
          var a = await D0.access();
          if(a.granted){ gate.hidden = true; if(tm){ clearInterval(tm); tm = null; } return; }
        }catch(e){}
        gate.hidden = false;
      };
      $("gateBtn").addEventListener("click", async function(){ try{ await D0.requestAccess(); }catch(e){} });
      $("gateSet").addEventListener("click", async function(){ try{ await D0.openSettings(); }catch(e){} });
      chk(); tm = setInterval(chk, 1200);
    }
  }

  ring(0); ui();
  loadKits().then(function(){
    try{ if(NP().SplashScreen) NP().SplashScreen.hide({fadeOutDuration: 200}); }catch(e){}
  }).catch(function(e){ say("imgMsg", "Data kit gagal dimuat: " + e.message, "bad"); });
})();
