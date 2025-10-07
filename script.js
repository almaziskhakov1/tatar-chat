// script.js - minimal client for pairing, WebRTC media and text chat via DataChannel
// IMPORTANT: set SIGNALING_URL to your Render service wss://...
const SIGNALING_URL = (window.SIGNALING_URL) || "wss://tatar-chat-1.onrender.com";

const startBtn = document.getElementById('startBtn');
const nextBtn = document.getElementById('nextBtn');
const statusEl = document.getElementById('status');
const localVideo = document.getElementById('localVideo');
const remoteVideo = document.getElementById('remoteVideo');
const messagesEl = document.getElementById('messages');
const msgInput = document.getElementById('msgInput');
const sendBtn = document.getElementById('sendBtn');

let ws;
let pc;
let dataChannel;
let localStream;

function logStatus(t){ statusEl.textContent = t; }

async function start() {
  startBtn.disabled = true;
  logStatus('Запрос доступа к камере...');
  try {
    localStream = await navigator.mediaDevices.getUserMedia({ video:true, audio:true });
    localVideo.srcObject = localStream;
  } catch (e) {
    alert('Ошибка доступа к камере/микрофону: ' + e.message);
    startBtn.disabled = false;
    return;
  }

  logStatus('Подключение к сигналингу...');
  ws = new WebSocket(SIGNALING_URL);
  ws.onopen = () => logStatus('Подключено к сигналингу, ожидаем пары...');
  ws.onmessage = async (ev) => {
    const data = JSON.parse(ev.data);
    handleSignal(data);
  };
  ws.onclose = () => {
    logStatus('Сигналинг отключён');
    startBtn.disabled = false;
    nextBtn.disabled = true;
  };
}

function sendSignal(obj){
  try { ws.send(JSON.stringify(obj)); } catch (e) {}
}

async function handleSignal(data){
  if (data.type === 'waiting') {
    logStatus('В очереди, ждём партнёра...');
    nextBtn.disabled = true;
  } else if (data.type === 'paired') {
    logStatus('Партнёр найден, устанавливаем соединение...');
    await setupPeer(data.initiator);
    nextBtn.disabled = false;
  } else if (data.type === 'offer') {
    await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    sendSignal({ type:'answer', sdp: answer });
  } else if (data.type === 'answer') {
    await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
  } else if (data.type === 'candidate') {
    try { await pc.addIceCandidate(new RTCIceCandidate(data.candidate)); } catch(e){}
  } else if (data.type === 'partner-left') {
    logStatus('Партнёр отключился');
    cleanupRemote();
  }
}

async function setupPeer(initiator) {
  pc = new RTCPeerConnection({ iceServers:[{ urls:'stun:stun.l.google.com:19302' }] });

  // add local tracks
  localStream.getTracks().forEach(t => pc.addTrack(t, localStream));

  pc.ontrack = (e) => {
    remoteVideo.srcObject = e.streams[0];
  };

  pc.onicecandidate = (e) => {
    if (e.candidate) sendSignal({ type:'candidate', candidate: e.candidate });
  };

  if (initiator) {
    dataChannel = pc.createDataChannel('chat');
    setupDataChannel();
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    sendSignal({ type:'offer', sdp: offer });
  } else {
    pc.ondatachannel = (e) => {
      dataChannel = e.channel;
      setupDataChannel();
    };
  }

  pc.onconnectionstatechange = () => {
    if (pc.connectionState === 'connected') logStatus('Соединение установлено');
    if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
      logStatus('Соединение разорвано');
      cleanupRemote();
    }
  };
}

function setupDataChannel(){
  if (!dataChannel) return;
  dataChannel.onopen = () => console.log('datachannel open');
  dataChannel.onmessage = (e) => {
    appendMessage('peer', e.data);
  };
}

function appendMessage(who, text){
  const div = document.createElement('div');
  div.className = 'msg ' + (who==='me' ? 'me' : 'peer');
  div.textContent = (who === 'me' ? 'Ты: ' : 'Партнёр: ') + text;
  messagesEl.appendChild(div);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

function cleanupRemote(){
  try {
    if (remoteVideo.srcObject) {
      remoteVideo.srcObject.getTracks().forEach(t => t.stop());
    }
  } catch(e){}
  remoteVideo.srcObject = null;
  if (pc) {
    try { pc.close(); } catch(e){}
    pc = null;
  }
  dataChannel = null;
}

// UI events
startBtn.addEventListener('click', start);
nextBtn.addEventListener('click', () => {
  sendSignal({ type:'next' });
  cleanupRemote();
  logStatus('Ищем следующего...');
  nextBtn.disabled = true;
});

sendBtn.addEventListener('click', () => {
  const t = msgInput.value.trim();
  if (!t || !dataChannel || dataChannel.readyState !== 'open') return;
  appendMessage('me', t);
  dataChannel.send(t);
  msgInput.value = '';
});

msgInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') sendBtn.click();
});
