// ============================================================================
// Shifts SRP - PT | Private Per-Agent Messaging (WhatsApp & Facebook Messenger)
// ============================================================================
// Strictly private to the currently authenticated agent.
// Supports text messages, voice notes (audio), and any file attachment.

(function () {
  function getState() {
    if (!window.DataService || !window.DataService.getCurrentUser()) {
      return { whatsapp: {}, messenger: {}, inbox: [] };
    }
    return window.DataService.getPrivateMessagingState();
  }

  function saveState(next) {
    return window.DataService.savePrivateMessagingState(next);
  }

  function connectChannel(channel, config) {
    const st = getState();
    st[channel] = Object.assign({}, st[channel] || {}, config, {
      connected: true,
      connectedAt: new Date().toISOString()
    });
    saveState(st);
    return st;
  }

  function disconnectChannel(channel) {
    const st = getState();
    st[channel] = { connected: false };
    saveState(st);
    return st;
  }

  function addIncomingMessage(msg) {
    const st = getState();
    st.inbox = st.inbox || [];
    st.inbox.unshift({
      id: msg.id || ("pm-" + Date.now() + "-" + Math.random().toString(36).slice(2, 6)),
      channel: msg.channel === "messenger" ? "messenger" : "whatsapp",
      senderName: msg.senderName || "Contacto",
      senderHandle: msg.senderHandle || "",
      msgType: msg.msgType || "text", // text | audio | file
      text: msg.text || "",
      audioUrl: msg.audioUrl || "",
      audioDuration: msg.audioDuration || "",
      fileName: msg.fileName || "",
      fileType: msg.fileType || "",
      fileSize: msg.fileSize || 0,
      fileUrl: msg.fileUrl || "",
      receivedAt: msg.receivedAt || new Date().toISOString(),
      read: false
    });
    if (st.inbox.length > 100) st.inbox = st.inbox.slice(0, 100);
    saveState(st);
    return st;
  }

  function markAllRead() {
    const st = getState();
    (st.inbox || []).forEach(function (m) { m.read = true; });
    saveState(st);
    return st;
  }

  // Generate a tiny valid WAV Data URL so simulated voice notes are genuinely playable
  function createDemoVoiceNoteUrl() {
    const sampleRate = 8000;
    const durationSec = 1.2;
    const numSamples = Math.floor(sampleRate * durationSec);
    const buffer = new ArrayBuffer(44 + numSamples);
    const view = new DataView(buffer);
    function writeStr(offset, str) {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    }
    writeStr(0, "RIFF");
    view.setUint32(4, 36 + numSamples, true);
    writeStr(8, "WAVEfmt ");
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate, true);
    view.setUint16(32, 1, true);
    view.setUint16(34, 8, true);
    writeStr(36, "data");
    view.setUint32(40, numSamples, true);
    for (let i = 0; i < numSamples; i++) {
      const freq = i < numSamples / 2 ? 440 : 523.25;
      const sample = 128 + Math.round(35 * Math.sin((2 * Math.PI * freq * i) / sampleRate));
      view.setUint8(44 + i, sample);
    }
    const bytes = new Uint8Array(buffer);
    let bin = "";
    for (let j = 0; j < bytes.length; j++) bin += String.fromCharCode(bytes[j]);
    return "data:audio/wav;base64," + btoa(bin);
  }

  async function syncFromWebhook(channel) {
    const st = getState();
    const cfg = st[channel];
    if (!cfg || !cfg.connected) return { added: 0 };

    if (cfg.webhookUrl) {
      const headers = {};
      if (cfg.token) headers["Authorization"] = "Bearer " + cfg.token;
      const res = await fetch(cfg.webhookUrl, { headers: headers });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const payload = await res.json();
      const items = Array.isArray(payload) ? payload : (payload.messages || []);
      const existingIds = new Set((st.inbox || []).map(function (m) { return m.id; }));
      let added = 0;
      items.forEach(function (item) {
        if (!item.id || !existingIds.has(item.id)) {
          addIncomingMessage(Object.assign({}, item, { channel: channel }));
          added++;
        }
      });
      return { added: added };
    }

    // Demo fallback when no external webhook URL is configured
    const samples = channel === "whatsapp"
      ? [
          {
            senderName: "Cliente Lisboa",
            senderHandle: "+351 912 345 678",
            msgType: "text",
            text: "Olá! Poderia confirmar o estado da minha encomenda, por favor?"
          },
          {
            senderName: "Sara (WhatsApp)",
            senderHandle: "+212 6 11 22 33 44",
            msgType: "audio",
            text: "Nota de voz (0:02)",
            audioUrl: createDemoVoiceNoteUrl(),
            audioDuration: "0:02"
          }
        ]
      : [
          {
            senderName: "Tiago Ferreira",
            senderHandle: "fb.com/tiago.f",
            msgType: "text",
            text: "Bom dia! Enviei o comprovativo em anexo pelo Messenger."
          }
        ];
    const pick = samples[Math.floor(Math.random() * samples.length)];
    addIncomingMessage(Object.assign({}, pick, { channel: channel }));
    return { added: 1 };
  }

  window.MessagingService = {
    getState: getState,
    connectChannel: connectChannel,
    disconnectChannel: disconnectChannel,
    addIncomingMessage: addIncomingMessage,
    markAllRead: markAllRead,
    syncFromWebhook: syncFromWebhook
  };
})();
