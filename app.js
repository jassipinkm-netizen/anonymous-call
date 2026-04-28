const CONFIG = {
    endpoint: "https://rgbhwxvjyjuqbtbqpnsp.supabase.co/functions/v1/realtime-db",
    apiKey: "ldb_live_9EHE7xDhNLg7qdaGCCusIyCbmjOh4HZbG-3uI9uFM-Q",
};

const userId = Math.random().toString(36).substring(7);
let roomId = "";

// State
let localStream;
let currentSlot = null;
let isJoined = false;
let lastFrameSent = 0;

// DOM Elements
const localVideo = document.getElementById('localVideo');
const remoteImage = document.getElementById('remoteImage');
const captureCanvas = document.getElementById('captureCanvas');
const captureCtx = captureCanvas.getContext('2d');
const createBtn = document.getElementById('createBtn');
const joinBtn = document.getElementById('joinBtn');
const leaveBtn = document.getElementById('leaveBtn');
const statusBadge = document.getElementById('statusBadge');
const placeholder = document.getElementById('placeholder');
const remoteLabel = document.getElementById('remoteLabel');
const setupOverlay = document.getElementById('setupOverlay');
const videoGrid = document.querySelector('.video-grid');
const roomIdInput = document.getElementById('roomIdInput');
const genRoomBtn = document.getElementById('genRoomBtn');

// Encryption Key (derived from Room ID)
function xorEncrypt(text, key) {
    let result = "";
    for (let i = 0; i < text.length; i++) {
        result += String.fromCharCode(text.charCodeAt(i) ^ key.charCodeAt(i % key.length));
    }
    return btoa(result);
}

function xorDecrypt(base64, key) {
    try {
        const text = atob(base64);
        let result = "";
        for (let i = 0; i < text.length; i++) {
            result += String.fromCharCode(text.charCodeAt(i) ^ key.charCodeAt(i % key.length));
        }
        return result;
    } catch (e) { return ""; }
}

// API Wrappers
async function apiUpsert(item) {
    try {
        await fetch(CONFIG.endpoint, {
            method: 'POST',
            headers: { 'x-api-key': CONFIG.apiKey, 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: [item] })
        });
    } catch (e) { console.error(e); }
}

async function fetchDbItems() {
    try {
        const res = await fetch(`${CONFIG.endpoint}?since=1970-01-01T00:00:00Z`, {
            headers: { 'x-api-key': CONFIG.apiKey }
        });
        const data = await res.json();
        return Array.isArray(data) ? data : [];
    } catch (e) { return []; }
}

async function initMedia() {
    try {
        localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        localVideo.srcObject = localStream;
        return true;
    } catch (err) { alert("Camera Error: " + err.message); return false; }
}

async function startCall(mode) {
    roomId = roomIdInput.value.trim().toUpperCase();
    if (!roomId) {
        alert("Please enter a Room ID!");
        return;
    }

    try {
        statusBadge.innerText = "Requesting Camera...";
        if (!localStream && !(await initMedia())) return;
        
        isJoined = true;
        setupOverlay.classList.add('hidden');
        videoGrid.classList.remove('hidden');
        leaveBtn.classList.remove('hidden');
        statusBadge.innerText = `Connecting to ${roomId}...`;

        // Start background tasks
        setInterval(async () => {
            if (!isJoined) return;
            const items = await fetchDbItems();
            handleDbUpdates(items);
        }, 1500);
        
        requestAnimationFrame(sendFrameLoop);
    } catch (err) { statusBadge.innerText = "Join Failed"; }
}

async function handleDbUpdates(items) {
    const roomItems = items.filter(i => i.title.startsWith(`room_${roomId}_`));
    const slot1 = roomItems.find(i => i.title === `room_${roomId}_slot_1`);
    const slot2 = roomItems.find(i => i.title === `room_${roomId}_slot_2`);

    if (!currentSlot) {
        const now = Date.now();
        const isSlot1Empty = !slot1 || (now - parseInt(slot1.content.split('|')[1]) > 10000);

        if (isSlot1Empty) {
            currentSlot = 1;
            await apiUpsert({ id: `r_${roomId}_s1`, title: `room_${roomId}_slot_1`, content: `${userId}|${now}` });
            statusBadge.innerText = "Host - Slot 1";
        } else {
            currentSlot = 2;
            await apiUpsert({ id: `r_${roomId}_s2`, title: `room_${roomId}_slot_2`, content: `${userId}|${now}` });
            statusBadge.innerText = "Peer - Slot 2";
        }
    }

    const otherSlot = currentSlot === 1 ? slot2 : slot1;
    if (otherSlot) {
        const otherUserId = otherSlot.content.split('|')[0];
        const isOtherActive = (Date.now() - parseInt(otherSlot.content.split('|')[1]) < 15000);

        if (isOtherActive) {
            placeholder.classList.add('hidden');
            remoteLabel.innerText = "Partner Live";
            const frameItem = roomItems.find(i => i.title === `frame_${otherUserId}` || i.title === `room_${roomId}_frame_${otherUserId}`);
            if (frameItem) {
                const decrypted = xorDecrypt(frameItem.content, roomId);
                if (decrypted) remoteImage.src = decrypted;
            }
        } else {
            placeholder.classList.remove('hidden');
            remoteLabel.innerText = "Waiting for Partner...";
        }
    }
}

async function sendFrameLoop() {
    if (!isJoined) return;
    const now = Date.now();
    if (now - lastFrameSent > 400) {
        captureCtx.drawImage(localVideo, 0, 0, captureCanvas.width, captureCanvas.height);
        const frameData = captureCanvas.toDataURL('image/jpeg', 0.2);
        const encryptedFrame = xorEncrypt(frameData, roomId);
        await apiUpsert({ id: `r_${roomId}_f_${userId}`, title: `room_${roomId}_frame_${userId}`, content: encryptedFrame });
        lastFrameSent = now;
    }
    requestAnimationFrame(sendFrameLoop);
}

// Event Listeners
createBtn.addEventListener('click', () => startCall('create'));
joinBtn.addEventListener('click', () => startCall('join'));
leaveBtn.addEventListener('click', () => location.reload());

genRoomBtn.addEventListener('click', () => {
    const randomId = Math.random().toString(36).substring(2, 8).toUpperCase();
    roomIdInput.value = randomId;
});

// Heartbeat
setInterval(async () => {
    if (currentSlot && isJoined) {
        await apiUpsert({ id: `r_${roomId}_s${currentSlot}`, title: `room_${roomId}_slot_${currentSlot}`, content: `${userId}|${Date.now()}` });
    }
}, 3000);
