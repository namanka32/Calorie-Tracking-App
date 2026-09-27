let activeUser = null;
let base64Image = null;
let dailyCalorieGoal = 2000;
let usersCache = [];
let selectedFromWheel = null;
const CIRCUMFERENCE = 2 * Math.PI * 50; // ~314.16 for r=50
const ACTIVE_USER_STORAGE_KEY = 'active_profile';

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
const imagePreviewContainer = document.getElementById('imagePreviewContainer');
const cancelPreviewBtn = document.getElementById('cancelPreviewBtn');
// const uploadPrompt = document.getElementById('uploadPrompt');
const scanBtn = document.getElementById('scanBtn');

// Ring DOM elements
const calorieProgressCircle = document.getElementById('calorieProgressCircle');
const consumedCalories = document.getElementById('consumedCalories');
const remainingCalories = document.getElementById('remainingCalories');
const todayMealCount = document.getElementById('todayMealCount');
const goalLabel = document.getElementById('goalLabel');
const editGoalBtn = document.getElementById('editGoalBtn');
const todayProtein = document.getElementById('todayProtein');
const todayCarbs = document.getElementById('todayCarbs');
const todayFat = document.getElementById('todayFat');
if (calorieProgressCircle) {
  calorieProgressCircle.style.strokeDasharray = `${CIRCUMFERENCE}`;
  calorieProgressCircle.style.strokeDashoffset = `${CIRCUMFERENCE}`;
}

const resultCard = document.getElementById('resultCard');
const dishName = document.getElementById('dishName');
const calories = document.getElementById('calories');
const protein = document.getElementById('protein');
const carbs = document.getElementById('carbs');
const fat = document.getElementById('fat');
const saveStatus = document.getElementById('saveStatus');

const showHistoryBtn = document.getElementById('showHistoryBtn');
const historyContainer = document.getElementById('historyContainer');
const historyList = document.getElementById('historyList');

const userBarCard = document.getElementById('userBarCard');
const statsCard = document.getElementById('statsCard');
const scannerCard = document.getElementById('scannerCard');
const historyCard = document.getElementById('historyCard');

const openPickerBtn = document.getElementById('openPickerBtn');
const selectedProfileLabel = document.getElementById('selectedProfileLabel');
const wheelModal = document.getElementById('wheelModal');
const wheelList = document.getElementById('wheelList');
const confirmWheelBtn = document.getElementById('confirmWheelBtn');

// 1. Initial Load: Fetch Users
window.addEventListener('DOMContentLoaded', fetchUsers);

async function fetchUsers() {
  try {
    const res = await fetch('/api/users');
    usersCache = await res.json();
    // Check if a profile was previously stored in LocalStorage
    const savedProfileStr = localStorage.getItem(ACTIVE_USER_STORAGE_KEY);
    if (savedProfileStr) {
      try {
        const savedProfile = JSON.parse(savedProfileStr);
        const matchedUser = usersCache.find(u => u.name === savedProfile.name);
        
        if (matchedUser) {
          setActiveUser(matchedUser.name, matchedUser.daily_calorie_goal);
          return;
        }
      } catch (err) {
        console.error('Failed to parse cached user:', err);
      }
    }
  } catch (err) {
    console.error(err)
    selectedProfileLabel.innerHTML = 'Error loading profiles';
  }
}

// // 2. Profile Selection with Custom Goal Extraction
// selectProfileBtn.addEventListener('click', () => {
//   const selectedName = userDropdown.value;
//   if (!selectedName) return alert('Please choose a profile first');

//   const foundUser = usersCache.find(u => u.name === selectedName);
//   const goal = foundUser ? foundUser.daily_calorie_goal : 2000;
//   setActiveUser(selectedName, goal);
// });

createProfileBtn.addEventListener('click', async () => {
  const name = newUserNameInput.value.trim();
  if (!name) return alert('Please enter a name');

  try {
    const res = await fetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, daily_calorie_goal: 2000 }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    setActiveUser(data.name, data.daily_calorie_goal || 2000);
  } catch (err) {
    alert(err.message);
  }
});

function setActiveUser(name, goal = 2000) {
  activeUser = name;
  dailyCalorieGoal = goal;

  localStorage.setItem(
    ACTIVE_USER_STORAGE_KEY,
    JSON.stringify({ name, daily_calorie_goal: goal })
  );

  if (goalLabel) goalLabel.innerText = dailyCalorieGoal;
  if (activeUserLabel) activeUserLabel.innerText = name;

  // Hide the profile selector card
  profileView.classList.add('hidden');

  // Reveal all the functional stacked cards
  userBarCard.classList.remove('hidden');
  statsCard.classList.remove('hidden');
  scannerCard.classList.remove('hidden');
  historyCard.classList.remove('hidden');

  resetScanState();
  refreshDailyStats();
  loadHistory();
}

// Switching users collapses the dashboard cards and shows profile selection again
switchUserBtn.addEventListener('click', () => {
  localStorage.removeItem(ACTIVE_USER_STORAGE_KEY);
  userBarCard.classList.add('hidden');
  statsCard.classList.add('hidden');
  scannerCard.classList.add('hidden');
  historyCard.classList.add('hidden');
  resultCard.classList.add('hidden');

  activateWheelModal();
  //fetchUsers();
});

// 3. Edit & Persist Daily Calorie Goal to Database
editGoalBtn?.addEventListener('click', async () => {
  if (!activeUser) return;

  const inputVal = prompt(`Set daily calorie target for ${activeUser} (kcal):`, dailyCalorieGoal);
  if (!inputVal) return;

  const newGoal = parseInt(inputVal, 10);
  if (isNaN(newGoal) || newGoal <= 0) {
    return alert('Please enter a valid positive number');
  }

  try {
    const res = await fetch(`/api/users/${activeUser}/goal`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ goal: newGoal }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);

    // Update state and refresh UI immediately
    dailyCalorieGoal = newGoal;
    goalLabel.innerText = dailyCalorieGoal;

    localStorage.setItem(
      ACTIVE_USER_STORAGE_KEY,
      JSON.stringify({ name: activeUser, daily_calorie_goal: newGoal })
    );

    // Update in-memory user list
    const cached = usersCache.find(u => u.name === activeUser);
    if (cached) cached.daily_calorie_goal = newGoal;

    await refreshDailyStats();
  } catch (err) {
    alert(err.message || 'Failed to update goal');
  }
});

// Instantly bump the UI metrics using the AI scan payload
function applyOptimisticStats(newMeal) {
  const currentConsumed = parseInt(consumedCalories?.innerText || '0', 10);
  const currentCount = parseInt(todayMealCount?.innerText || '0', 10);

  const updatedConsumed = currentConsumed + (Number(newMeal.calories) || 0);
  const updatedCount = currentCount + 1;

  // 1. Update text tallies
  if (consumedCalories) consumedCalories.innerText = updatedConsumed;
  if (todayMealCount) todayMealCount.innerText = `${updatedCount} logged`;

  // 2. Update remaining/over indicator
  const remaining = dailyCalorieGoal - updatedConsumed;
  if (remaining < 0) {
    if (calorieProgressCircle) {
      calorieProgressCircle.classList.remove('text-emerald-400');
      calorieProgressCircle.classList.add('text-rose-500');
    }
    if (remainingCalories) {
      remainingCalories.innerText = `+${Math.abs(remaining)} over`;
      remainingCalories.className = 'text-base font-bold text-rose-400';
    }
  } else {
    if (calorieProgressCircle) {
      calorieProgressCircle.classList.remove('text-rose-500');
      calorieProgressCircle.classList.add('text-emerald-400');
    }
    if (remainingCalories) {
      remainingCalories.innerText = `${remaining} kcal`;
      remainingCalories.className = 'text-base font-bold text-purple-300';
    }
  }

  // 3. Increment macros
  if (todayProtein) {
    const curP = parseInt(todayProtein.innerText || '0', 10);
    todayProtein.innerText = `${curP + (Number(newMeal.protein) || 0)}g`;
  }
  if (todayCarbs) {
    const curC = parseInt(todayCarbs.innerText || '0', 10);
    todayCarbs.innerText = `${curC + (Number(newMeal.carbs) || 0)}g`;
  }
  if (todayFat) {
    const curF = parseInt(todayFat.innerText || '0', 10);
    todayFat.innerText = `${curF + (Number(newMeal.fat) || 0)}g`;
  }

  // 4. Animate SVG circle
  if (calorieProgressCircle) {
    const progress = Math.min(updatedConsumed / dailyCalorieGoal, 1);
    const offset = CIRCUMFERENCE - (progress * CIRCUMFERENCE);
    calorieProgressCircle.style.strokeDashoffset = offset;
  }
}

// 4. Calculate Stats & Animate Ring against Active User Goal
async function refreshDailyStats() {
  if (!activeUser) return;

  try {
    const res = await fetch(`/api/history/${activeUser}`);
    const items = await res.json();

    const todayStr = new Date().toISOString().split('T')[0];
    const todayItems = items.filter(item => item.created_at && item.created_at.startsWith(todayStr));

    let totalCals = 0;
    let totalP = 0;
    let totalC = 0;
    let totalF = 0;

    todayItems.forEach(item => {
      totalCals += item.calories || 0;
      totalP += item.protein || 0;
      totalC += item.carbs || 0;
      totalF += item.fat || 0;
    });

    // Update UI numbers
    consumedCalories.innerText = totalCals;
    goalLabel.innerText = dailyCalorieGoal;
    todayMealCount.innerText = `${todayItems.length} logged`;

    todayProtein.innerText = `${totalP}g`;
    todayCarbs.innerText = `${totalC}g`;
    todayFat.innerText = `${totalF}g`;

    // Calculate ring offset and remaining calories
    const remaining = dailyCalorieGoal - totalCals;
    const progress = Math.min(totalCals / dailyCalorieGoal, 1);
    const offset = CIRCUMFERENCE - (progress * CIRCUMFERENCE);
    calorieProgressCircle.style.strokeDashoffset = offset;

    if (remaining < 0) {
      // Exceeded Target
      calorieProgressCircle.classList.remove('text-emerald-400');
      calorieProgressCircle.classList.add('text-rose-500');
      remainingCalories.innerText = `+${Math.abs(remaining)} over`;
      remainingCalories.className = 'text-base font-bold text-rose-400';
    } else {
      // Under Target
      calorieProgressCircle.classList.remove('text-rose-500');
      calorieProgressCircle.classList.add('text-emerald-400');
      remainingCalories.innerText = `${remaining} kcal`;
      remainingCalories.className = 'text-base font-bold text-purple-300';
    }
  } catch (err) {
    console.error('Failed to update daily stats ring:', err);
  }
}

// 5. Image Capture & Compression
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

      // uploadPrompt.classList.add('hidden');
      imagePreview.src = compressed;
      imagePreviewContainer.classList.remove('hidden');
      scanBtn.disabled = false;
      resultCard.classList.add('hidden');
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

// 6. Trigger Server-Side Gemini Analysis & Conditional Auto-Save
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
    resultCard.classList.remove('hidden');

    applyOptimisticStats(data);

    // Automatically persist to Turso
    await autoSaveMeal(data);

    await refreshDailyStats();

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

cancelPreviewBtn.addEventListener('click', resetScanState);

// 8. Fetch and Render History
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
  imagePreviewContainer.classList.add('hidden');
  // uploadPrompt.classList.remove('hidden');
  scanBtn.disabled = true;
  resultCard.classList.add('hidden');
}

const MOTIVATIONAL_QUOTES = [
  "🍓 tiny steps, big changes",
  "🥑 fuel your body",
  "🎀 progress, not perfection",
  "🐰 you’re doing amazing",
  "🍋 fresh start, every day",
  "🌸 one meal at a time",
  "✨ glow & grow",
  "🧸 be kind to yourself",
  "🍒 treat yourself kindly",
  "💕 you’ve got this!",
  "🌱 little by little",
  "☁️ healthy & happy"
];

function renderAmbientQuotes() {
  const container = document.getElementById('ambientQuotesLayer');
  if (!container) return;

  // Pre-defined non-colliding screen quadrants (top, bottom, sides)
  // Keeps the quotes visible around the central card without clustering in the center
// Define 8 distinct edge zones (4 left column, 4 right column) to avoid center card collision
  const zones = [
    { side: 'left', minTop: 5, maxTop: 20 },
    { side: 'right', minTop: 5, maxTop: 20 },
    { side: 'left', minTop: 28, maxTop: 45 },
    { side: 'right', minTop: 28, maxTop: 45 },
    { side: 'left', minTop: 52, maxTop: 70 },
    { side: 'right', minTop: 52, maxTop: 70 },
    { side: 'left', minTop: 75, maxTop: 90 },
    { side: 'right', minTop: 75, maxTop: 90 },
  ];

  const getRandom = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

  // Shuffle quotes
  const shuffled = [...MOTIVATIONAL_QUOTES].sort(() => 0.5 - Math.random());

  container.innerHTML = zones.map((zone, i) => {
    const text = shuffled[i % shuffled.length];
    
    // 1. Generate random vertical position within the zone bounds
    const topPos = getRandom(zone.minTop, zone.maxTop);

    // 2. Generate random horizontal margin (2% to 8% from screen edges)
    const horizPos = getRandom(2, 8);
    const horizStyle = zone.side === 'left' ? `left: ${horizPos}%;` : `right: ${horizPos}%;`;

    // 3. Generate random rotation tilt between -8deg and +8deg
    const rotation = getRandom(-8, 8);

    return `
      <div 
        class="absolute text-[11px] sm:text-xs font-medium tracking-wide text-purple-200/40 bg-purple-950/20 backdrop-blur-[2px] border border-purple-500/10 px-2.5 py-1 rounded-full shadow-sm select-none pointer-events-none transition-all duration-500"
        style="top: ${topPos}%; ${horizStyle} transform: rotate(${rotation}deg);"
      >
        ${text}
      </div>
    `;
  }).join('');
}

// Call on startup
window.addEventListener('DOMContentLoaded', () => {
  renderAmbientQuotes();
});

// Open Wheel Modal
openPickerBtn?.addEventListener('click', () => {
  activateWheelModal();
});

function activateWheelModal() {
  if (usersCache.length === 0) return alert('No profiles found. Create one first!');
  renderWheelItems();
  wheelModal.classList.remove('hidden');
  
  // Center initial selection
  setTimeout(() => {
    updateWheelTransforms();
  }, 50);
}

// Close Modal on Confirm
confirmWheelBtn?.addEventListener('click', () => {
  if (!selectedFromWheel) return alert('Please scroll to select a profile first.');
  if (selectedFromWheel) {
    selectedProfileLabel.innerText = `${selectedFromWheel.name} (${selectedFromWheel.daily_calorie_goal} kcal)`;
  }
  wheelModal.classList.add('hidden');
  setActiveUser(selectedFromWheel.name, selectedFromWheel.daily_calorie_goal);
});

// Render profiles inside wheel
function renderWheelItems() {
  if (!wheelList) return;
  
  wheelList.innerHTML = usersCache.map((u, index) => `
    <div 
      data-name="${u.name}" 
      data-goal="${u.daily_calorie_goal}"
      class="wheel-item snap-center h-12 flex items-center justify-center font-bold text-slate-300 text-sm cursor-pointer rounded-xl transition-all"
    >
      ${u.name} <span class="text-xs font-normal text-purple-300/60 ml-2">(${u.daily_calorie_goal} kcal)</span>
    </div>
  `).join('');

  // Default selection to first user if none selected
  if (!selectedFromWheel && usersCache.length > 0) {
    selectedFromWheel = usersCache[0];
    selectedProfileLabel.innerText = `${usersCache[0].name} (${usersCache[0].daily_calorie_goal} kcal)`;
  }
}

// 3D Perspective Scaling, Opacity, and Blur logic on Scroll
wheelList?.addEventListener('scroll', updateWheelTransforms);

function updateWheelTransforms() {
  const items = wheelList.querySelectorAll('.wheel-item');
  const containerRect = wheelList.getBoundingClientRect();
  const containerCenter = containerRect.top + containerRect.height / 2;

  let closestItem = null;
  let minDistance = Infinity;

  items.forEach(item => {
    const itemRect = item.getBoundingClientRect();
    const itemCenter = itemRect.top + itemRect.height / 2;
    const distance = Math.abs(containerCenter - itemCenter);

    // Dynamic wheel distortion metrics
    const maxDist = containerRect.height / 2;
    const normalizedDist = Math.min(distance / maxDist, 1); // 0 at center, 1 at edges

    const scale = 1 - (normalizedDist * 0.35); // Shrinks down to 65% size near edges
    const opacity = 1 - (normalizedDist * 0.75); // Fades out to 25% opacity
    const blur = normalizedDist * 1.5; // Max 4px blur on edge elements

    item.style.transform = `scale(${scale})`;
    item.style.opacity = opacity;
    item.style.filter = `blur(${blur}px)`;

    if (distance < minDistance) {
      minDistance = distance;
      closestItem = item;
    }
  });

  // Highlight center profile and update tracker state
  if (closestItem) {
    items.forEach(i => i.classList.remove('text-emerald-400', 'text-slate-300'));
    closestItem.classList.add('text-emerald-400');

    const name = closestItem.getAttribute('data-name');
    const goal = Number(closestItem.getAttribute('data-goal'));
    selectedFromWheel = { name, daily_calorie_goal: goal };
  }
}

// // Update Profile Select Button logic to read from wheel selection
// selectProfileBtn.addEventListener('click', () => {
//   if (!selectedFromWheel) return alert('Please choose a profile first');
//   setActiveUser(selectedFromWheel.name, selectedFromWheel.daily_calorie_goal);
// });