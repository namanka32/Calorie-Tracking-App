let activeUser = null;
let base64Image = null;

// DOM Elements
const profileView = document.getElementById('profileView');
const mainDashboardView = document.getElementById('mainDashboardView');
const userDropdown = document.getElementById('userDropdown');
const selectProfileBtn = document.getElementById('selectProfileBtn');
const newUserNameInput = document.getElementById('newUserNameInput');
const createProfileBtn = document.getElementById('createProfileBtn');

const activeUserLabel = document.getElementById('activeUserLabel');
const switchUserBtn = document.getElementById('switchUserBtn');
const cameraInput = document.getElementById('cameraInput');
const galleryInput = document.getElementById('galleryInput');
const cameraBtn = document.getElementById('cameraBtn');
const galleryBtn = document.getElementById('galleryBtn');
const imagePreview = document.getElementById('imagePreview');
const uploadPrompt = document.getElementById('uploadPrompt');
const scanBtn = document.getElementById('scanBtn');

const resultBox = document.getElementById('resultBox');
const dishName = document.getElementById('dishName');
const calories = document.getElementById('calories');
const protein = document.getElementById('protein');
const carbs = document.getElementById('carbs');
const fat = document.getElementById('fat');
const saveStatus = document.getElementById('saveStatus');

const showHistoryBtn = document.getElementById('showHistoryBtn');
const historyContainer = document.getElementById('historyContainer');
const historyList = document.getElementById('historyList');

// 1. Initial Load: Fetch Users
window.addEventListener('DOMContentLoaded', fetchUsers);

async function fetchUsers() {
  try {
    const res = await fetch('/api/users');
    const users = await res.json();
    userDropdown.innerHTML = users.length === 0
      ? '<option value="" disabled selected>No profiles found. Create one!</option>'
      : '<option value="" disabled selected>Select an existing profile</option>' + 
        users.map(u => `<option value="${u}">${u}</option>`).join('');
  } catch (err) {
    userDropdown.innerHTML = '<option value="" disabled>Error loading profiles</option>';
  }
}

// 2. Profile Handlers
selectProfileBtn.addEventListener('click', () => {
  const selected = userDropdown.value;
  if (!selected) return alert('Please choose a profile first');
  setActiveUser(selected);
});

createProfileBtn.addEventListener('click', async () => {
  const name = newUserNameInput.value.trim();
  if (!name) return alert('Please enter a name');

  try {
    const res = await fetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    setActiveUser(data.name);
  } catch (err) {
    alert(err.message);
  }
});

function setActiveUser(name) {
  activeUser = name;
  activeUserLabel.innerText = name;
  profileView.classList.add('hidden');
  mainDashboardView.classList.remove('hidden');
  resetScanState();
}

switchUserBtn.addEventListener('click', () => {
  activeUser = null;
  mainDashboardView.classList.add('hidden');
  profileView.classList.remove('hidden');
  historyContainer.classList.add('hidden');
  fetchUsers();
});

// 3. Image Capture & Compression
cameraBtn.addEventListener('click', () => cameraInput.click());
galleryBtn.addEventListener('click', () => galleryInput.click());

cameraInput.addEventListener('change', (e) => handleImage(e.target.files[0]));
galleryInput.addEventListener('change', (e) => handleImage(e.target.files[0]));

function handleImage(file) {
  if (!file) return;

  const reader = new FileReader();
  reader.onload = (e) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      const MAX_SIZE = 800;
      let width = img.width;
      let height = img.height;

      if (width > height && width > MAX_SIZE) {
        height *= MAX_SIZE / width;
        width = MAX_SIZE;
      } else if (height > MAX_SIZE) {
        width *= MAX_SIZE / height;
        height = MAX_SIZE;
      }

      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, width, height);

      const compressed = canvas.toDataURL('image/jpeg', 0.8);
      base64Image = compressed.split(',')[1];

      uploadPrompt.classList.add('hidden');
      imagePreview.src = compressed;
      imagePreview.classList.remove('hidden');
      scanBtn.disabled = false;
      resultBox.classList.add('hidden');
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

// 4. Trigger Server-Side Gemini Analysis & Conditional Auto-Save
scanBtn.addEventListener('click', async () => {
  if (!base64Image) return;

  scanBtn.disabled = true;
  scanBtn.innerText = 'Analyzing Meal...';

  try {
    const res = await fetch('/api/analyze', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageBase64: base64Image }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    // If AI confirms image is NOT food:
    if (!data.is_food) {
      alert('No food detected in this image. Meal was not added to history.');
      resetScanState();
      return;
    }

    // Display Nutrition
    dishName.innerText = data.dish_name;
    calories.innerText = `${data.calories} kcal`;
    protein.innerText = `${data.protein}g`;
    carbs.innerText = `${data.carbs}g`;
    fat.innerText = `${data.fat}g`;
    saveStatus.innerText = '✓ Auto-saved to history';
    saveStatus.className = 'text-[10px] text-emerald-400 font-medium';
    resultBox.classList.remove('hidden');

    // Automatically persist to Turso
    await autoSaveMeal(data);

    // Refresh history if already open
    if (!historyContainer.classList.contains('hidden')) {
      await loadHistory();
    }
  } catch (err) {
    alert(err.message || 'Error scanning photo');
  } finally {
    scanBtn.disabled = false;
    scanBtn.innerText = 'Analyze Meal';
  }
});

async function autoSaveMeal(mealData) {
  try {
    const res = await fetch('/api/history', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        user_name: activeUser,
        dish_name: mealData.dish_name,
        calories: mealData.calories,
        protein: mealData.protein,
        carbs: mealData.carbs,
        fat: mealData.fat,
      }),
    });

    if (!res.ok) throw new Error('Auto-save failed');
  } catch (err) {
    console.error('Failed to auto-save:', err);
    saveStatus.innerText = '⚠ Failed to save to database';
    saveStatus.className = 'text-[10px] text-rose-400 font-medium';
  }
}

// 5. Fetch and Render History
showHistoryBtn.addEventListener('click', async () => {
  if (historyContainer.classList.contains('hidden')) {
    historyContainer.classList.remove('hidden');
    showHistoryBtn.innerText = 'Hide Meal History';
    await loadHistory();
  } else {
    historyContainer.classList.add('hidden');
    showHistoryBtn.innerText = '📜 Show Entire Meal History';
  }
});

async function loadHistory() {
  historyList.innerHTML = '<p class="text-xs text-slate-500">Loading history...</p>';

  try {
    const res = await fetch(`/api/history/${activeUser}`);
    const items = await res.json();

    if (items.length === 0) {
      historyList.innerHTML = '<p class="text-xs text-slate-500 text-center py-2">No meals logged yet.</p>';
      return;
    }

    historyList.innerHTML = items.map(item => `
      <div class="bg-slate-900 border border-slate-700/60 p-2.5 rounded-xl flex justify-between items-center text-xs">
        <div>
          <p class="font-bold text-slate-200 capitalize">${item.dish_name}</p>
          <p class="text-[10px] text-slate-400">${item.created_at} • P: ${item.protein}g | C: ${item.carbs}g | F: ${item.fat}g</p>
        </div>
        <span class="font-bold text-emerald-400">${item.calories} kcal</span>
      </div>
    `).join('');
  } catch (err) {
    historyList.innerHTML = '<p class="text-xs text-rose-400">Failed to load history records.</p>';
  }
}

function resetScanState() {
  base64Image = null;
  imagePreview.src = '';
  imagePreview.classList.add('hidden');
  uploadPrompt.classList.remove('hidden');
  scanBtn.disabled = true;
  resultBox.classList.add('hidden');
}
