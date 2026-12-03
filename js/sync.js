async function autoDownloadMasterStudents(targetDateStr) {
  if (!navigator.onLine) {
    loadLocalHistoryToMemory();
    return;
  }

  if (!targetDateStr) {
    const d = new Date();
    const realToday = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const monDate = document.getElementById("monitoring-date-filter") ? document.getElementById("monitoring-date-filter").value : "";
    const dashDate = document.getElementById("dashboard-date-filter") ? document.getElementById("dashboard-date-filter").value : "";
    targetDateStr = formatCleanDateLocal(monDate || dashDate || realToday);
  } else {
    targetDateStr = formatCleanDateLocal(targetDateStr);
  }

  try {
    const { data: studentsData } = await supabaseClient.from('siswa').select('*');
    const { data: allAttendanceData } = await supabaseClient.from('absensi_harian').select('*');
    const { data: tlData } = await supabaseClient.from('tindak_lanjut').select('*');
    const { data: liburData } = await supabaseClient.from('hari_libur').select('*');

    const { data: timeData } = await supabaseClient.from('pengaturan_waktu_absensi').select('*');
    if (timeData && Array.isArray(timeData) && timeData.length > 0) {
      const timeObj = {};
      timeData.forEach(t => {
        const k = t.kunci_waktu || t.KUNCI_WAKTU;
        const v = t.nilai || t.NILAI;
        if (k) timeObj[k] = v;
      });
      applyTimeSettingsFromCloud(timeObj);
    }

    const { data: configData } = await supabaseClient.from('pengaturan_absensi').select('*');
    if (configData && Array.isArray(configData) && configData.length > 0) {
      const cfgMap = {};
      configData.forEach(c => {
        const k = c.kunci || c.KUNCI;
        const v = c.nilai || c.NILAI;
        if (k) cfgMap[k] = v;
      });

      const schoolName = cfgMap.SCHOOL_NAME || localStorage.getItem("SCHOOL_NAME") || "SMKS UNGGULAN WAKATOBI";
      const academicYear = cfgMap.ACADEMIC_YEAR || localStorage.getItem("ACADEMIC_YEAR") || "2026/2027";
      const principalName = cfgMap.PRINCIPAL_NAME || localStorage.getItem("PRINCIPAL_NAME") || "";
      const principalNip = cfgMap.PRINCIPAL_NIP || localStorage.getItem("PRINCIPAL_NIP") || "";

      localStorage.setItem("SCHOOL_NAME", schoolName);
      localStorage.setItem("ACADEMIC_YEAR", academicYear);
      localStorage.setItem("PRINCIPAL_NAME", principalName);
      localStorage.setItem("PRINCIPAL_NIP", principalNip);

      const headerEl = document.getElementById("app-header-school-name");
      const nameInput = document.getElementById("input-school-name");
      const yearInput = document.getElementById("input-academic-year");
      const prinNameInput = document.getElementById("input-principal-name");
      const prinNipInput = document.getElementById("input-principal-nip");

      if (headerEl) headerEl.innerText = `${schoolName} (${academicYear})`;
      if (nameInput) nameInput.value = schoolName;
      if (yearInput) yearInput.value = academicYear;
      if (prinNameInput) prinNameInput.value = principalName;
      if (prinNipInput) prinNipInput.value = principalNip;
    }

    if (liburData && Array.isArray(liburData)) {
      fetchedHariLiburList = liburData.map(item => ({
        tanggal: formatCleanDateLocal(item.tanggal || item.TANGGAL),
        keterangan: item.keterangan || item.KETERANGAN_LIBUR || ""
      }));
      localStorage.setItem("CACHE_HARI_LIBUR", JSON.stringify(fetchedHariLiburList));
    }

    if (studentsData && Array.isArray(studentsData)) {
      const normalizedStudents = studentsData.map(s => {
        const id = s.id_siswa || s.peserta_didik_id || s.ID_SISWA;
        const nisnVal = s.nisn || s.NISN || "-";
        const namaVal = s.nama_siswa || s.nama || s.NAMA_SISWA || "";
        const kelasVal = s.nama_kelas || s.kelas || s.KELAS || "";
        const ttlVal = s.ttl || s.TTL || "-";
        const statusVal = s.status || s.STATUS;
        let activeBool = true;

        if (typeof s.status_aktif === "boolean") {
          activeBool = s.status_aktif;
        } else if (typeof s.active === "boolean") {
          activeBool = s.active;
        } else if (statusVal !== undefined && statusVal !== null) {
          activeBool = (statusVal === 'Aktif' || statusVal === true || String(statusVal).toLowerCase() === 'true');
        }

        return {
          id_siswa: String(id).trim(),
          nisn: String(nisnVal).trim(),
          nama: String(namaVal).trim(),
          kelas: String(kelasVal).trim(),
          ttl: String(ttlVal).trim(),
          active: activeBool
        };
      }).filter(s => s.id_siswa);

      if (db) {
        const tx = db.transaction("students", "readwrite");
        const store = tx.objectStore("students");
        store.clear();
        normalizedStudents.forEach(s => store.put(s));
        tx.oncomplete = () => {
          loadStudentsView();
          populateClassDropdowns();
        };
      }
    }

    if (allAttendanceData && Array.isArray(allAttendanceData)) {
      const normalizedHistory = allAttendanceData.map(a => {
        const tgl = formatCleanDateLocal(a.tanggal || a.TANGGAL);
        const idS = a.id_siswa || a.ID_SISWA;
        const logId = a.log_id || a.LOG_ID || `${tgl}-${idS}`;
        const stAkhir = a.status_akhir || a.STATUS_AKHIR || a.status || a.STATUS_PRESENSI || "HADIR";

        return {
          queue_id: String(logId),
          tanggal: tgl,
          id_siswa: String(idS).trim(),
          nama: a.nama_siswa || a.nama || a.NAMA_SISWA || "",
          kelas: a.nama_kelas || a.kelas || a.KELAS || "",
          jam_pagi: a.jam_pagi || a.JAM_PAGI || a.waktu_masuk || "",
          status_pagi: a.status_pagi || a.STATUS_PAGI || "",
          jam_siang: a.jam_siang || a.JAM_SIANG || a.waktu_pulang || "",
          status_siang: a.status_siang || a.STATUS_SIANG || "",
          status_akhir: String(stAkhir).toUpperCase(),
          status_presensi: String(stAkhir).toUpperCase()
        };
      });

      fetchedAttendanceHistory = normalizedHistory;
      fetchedTodayAttendance = normalizedHistory.filter(r => r.tanggal === targetDateStr);
    } else {
      fetchedAttendanceHistory = [];
      fetchedTodayAttendance = [];
    }

    if (tlData && Array.isArray(tlData)) {
      const cloudTLStore = {};
      tlData.forEach(row => {
        const idS = String(row.id_siswa || row.ID_SISWA || "").trim();
        if (idS) {
          cloudTLStore[idS] = {
            tanggal: row.tanggal || row.tanggal_penanganan || row.TANGGAL || "",
            catatan: row.catatan || row.catatan_penanganan || row.CATATAN || "",
            kategori: row.kategori || row.KATEGORI || ""
          };
        }
      });
      localStorage.setItem("TL_STATUS_STORE", JSON.stringify(cloudTLStore));
    }

    updateMonitoringDashboard();
    renderDashboardView();

  } catch (e) {
    console.error("Gagal memuat data dari Server:", e);
    loadLocalHistoryToMemory();
  }
}

async function triggerManualSync() {
  if (!navigator.onLine) {
    alert("Perangkat sedang Offline. Pastikan koneksi internet terhubung untuk mengirim antrean!");
    return;
  }
  
  const btnSync = document.getElementById("btn-manual-sync");
  const originalHTML = btnSync.innerHTML;
  
  btnSync.disabled = true;
  btnSync.innerHTML = `<i class="fa-solid fa-spinner fa-spin text-[10px]"></i><span>Mengirim...</span>`;
  
  await syncQueueToGAS();
  
  btnSync.disabled = false;
  btnSync.innerHTML = originalHTML;
}

async function syncQueueToGAS() {
  const queueData = await getAllQueueFromDB();
  const infoEl = document.getElementById("sync-info-text");
  if (queueData.length === 0) {
    if (infoEl) infoEl.innerText = "Antrean kosong (semua data tersimpan).";
    return;
  }

  try {
    const payload = queueData.map(q => {
      const jamPagi = q.jam_pagi || (q.sesi === "PAGI" ? q.jam : null);
      const statusPagi = q.status_pagi || (q.sesi === "PAGI" ? q.status_presensi : null);
      const jamSiang = q.jam_siang || (q.sesi === "SIANG" ? q.jam : null);
      const statusSiang = q.status_siang || (q.sesi === "SIANG" ? q.status_presensi : null);
      const statusAkhir = q.status_akhir || q.status_presensi;

      return {
        log_id: `${q.tanggal}-${q.id_siswa}`,
        tanggal: q.tanggal,
        id_siswa: q.id_siswa,
        nama_siswa: q.nama,
        nama_kelas: q.kelas,
        waktu_masuk: jamPagi,
        waktu_pulang: jamSiang,
        status: statusAkhir,
        jam_pagi: jamPagi,
        status_pagi: statusPagi,
        jam_siang: jamSiang,
        status_siang: statusSiang,
        status_akhir: statusAkhir,
        mode_waktu: isManualTimeMode ? "MANUAL" : "AUTO"
      };
    });

    const { error } = await supabaseClient.from('absensi_harian').upsert(payload, { onConflict: 'log_id' });

    if (!error) {
      const tx = db.transaction("attendance_queue", "readwrite");
      const store = tx.objectStore("attendance_queue");
      queueData.forEach(q => store.delete(q.queue_id));
      
      tx.oncomplete = () => {
        updateQueueCountUI();
        if (infoEl) infoEl.innerText = "Berhasil terkirim ke Server!";
      };
    } else {
      console.error("Server Error:", error);
      alert("Gagal mengirim ke Server: " + error.message);
      if (infoEl) infoEl.innerText = "Gagal sinkron. Cek RLS / Koneksi.";
    }
  } catch (e) {
    console.error("Gagal sinkron ke Server:", e);
    alert("Terjadi kesalahan saat pengiriman data.");
  }
}
