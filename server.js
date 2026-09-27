import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@libsql/client';
import { GoogleGenAI, Type } from '@google/genai';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();

app.use(cors());
app.use(express.json({ limit: '10mb' })); // Allows compressed base64 images
app.use(express.static(path.join(__dirname, 'public')));

// Connect to Turso Cloud SQLite
const db = createClient({
  url: process.env.TURSO_DATABASE_URL,
  authToken: process.env.TURSO_AUTH_TOKEN,
});

// // Ensure tables exist matching your schema
// async function initDb() {
//   await db.execute(`
//     CREATE TABLE IF NOT EXISTS users (
//       id INTEGER PRIMARY KEY AUTOINCREMENT,
//       name TEXT UNIQUE NOT NULL,
//       created_at TEXT DEFAULT CURRENT_TIMESTAMP
//     );
//   `);
//   await db.execute(`
//     CREATE TABLE IF NOT EXISTS user_history (
//       user_name TEXT,
//       created_at TEXT DEFAULT CURRENT_TIMESTAMP,
//       dish_name TEXT,
//       calories INTEGER,
//       protein INTEGER,
//       carbs INTEGER,
//       fat INTEGER,
//       CONSTRAINT username_foreignkey FOREIGN KEY (user_name) REFERENCES users(name)
//     );
//   `);
// }
// initDb().catch(console.error);

// Helper for exponential delay with jitter
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function callGeminiWithBackoff(ai, requestConfig, maxRetries = 3, initialDelayMs = 1000) {
  let attempt = 0;
  let delay = initialDelayMs;

  while (attempt < maxRetries) {
    try {
      attempt++;
      return await ai.models.generateContent(requestConfig);
    } catch (err) {
      // Check for 503 (UNAVAILABLE), 429 (RESOURCE_EXHAUSTED / Rate Limit), or transient network dropouts
      const isTransient = 
        err?.status === 503 || 
        err?.status === 429 || 
        err?.message?.includes('503') || 
        err?.message?.includes('429') ||
        err?.message?.includes('UNAVAILABLE') ||
        err?.message?.includes('high demand');

      if (isTransient && attempt < maxRetries) {
        // Add random jitter (+/- 20%) to avoid thundering herd problem
        const jitter = delay * (0.8 + Math.random() * 0.4);
        console.warn(`[Gemini 503/429] Attempt ${attempt} failed due to high demand. Retrying in ${Math.round(jitter)}ms...`);
        
        await wait(jitter);
        delay *= 2; // Exponential growth: 1s -> 2s -> 4s
        continue;
      }

      // If it's not a transient error or retries are exhausted, bubble up
      throw err;
    }
  }
}

// GET /api/users - Return user list along with their goals
app.get('/api/users', async (req, res) => {
  try {
    const result = await db.execute('SELECT name, COALESCE(daily_calorie_goal, 2000) AS daily_calorie_goal FROM users ORDER BY name ASC');
    // Returns array of objects: [{ name: "Alex", daily_calorie_goal: 2200 }, ...]
    res.json(result.rows);
  } catch (err) {
    console.error('Fetch users error:', err);
    res.status(500).json({ error: 'Failed to load users' });
  }
});

// POST /api/users - Create new user with optional default goal
app.post('/api/users', async (req, res) => {
  const { name, daily_calorie_goal } = req.body;
  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'User name is required' });
  }

  const cleanName = name.trim();
  const goal = Number(daily_calorie_goal) > 0 ? Number(daily_calorie_goal) : 2000;

  try {
    await db.execute({
      sql: 'INSERT INTO users (name, daily_calorie_goal) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET daily_calorie_goal = excluded.daily_calorie_goal',
      args: [cleanName, goal],
    });
    res.json({ name: cleanName, daily_calorie_goal: goal });
  } catch (err) {
    console.error('Create user error:', err);
    res.status(500).json({ error: 'Failed to save user' });
  }
});

// PATCH /api/users/:name/goal - Update calorie goal for active profile
app.patch('/api/users/:name/goal', async (req, res) => {
  const { name } = req.params;
  const { goal } = req.body;

  const numericGoal = Number(goal);
  if (!numericGoal || numericGoal <= 0) {
    return res.status(400).json({ error: 'Valid positive integer goal is required' });
  }

  try {
    await db.execute({
      sql: 'UPDATE users SET daily_calorie_goal = ? WHERE name = ?',
      args: [numericGoal, name],
    });
    res.json({ success: true, name: name, daily_calorie_goal: numericGoal });
  } catch (err) {
    console.error('Update goal error:', err);
    res.status(500).json({ error: 'Failed to update calorie goal' });
  }
});

// 3. Analyze Image with Gemini Vision (Configured to gemini-3.6-flash with backoff)
app.post('/api/analyze', async (req, res) => {
  const { imageBase64 } = req.body;
  if (!imageBase64) return res.status(400).json({ error: 'Image is required' });

  try {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

    const requestConfig = {
      model: 'gemini-3.6-flash',
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: 'Analyze this photo. Determine if it depicts edible food or a meal. If it is food, set is_food to true, identify dish_name, and estimate nutritional values. If it is NOT food, set is_food to false, set dish_name to "Not food", and zero out the nutrition metrics.'
            },
            { inlineData: { mimeType: 'image/jpeg', data: imageBase64 } },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            is_food: { type: Type.BOOLEAN, description: 'True if food is identified, false otherwise' },
            dish_name: { type: Type.STRING },
            calories: { type: Type.INTEGER },
            protein: { type: Type.INTEGER },
            carbs: { type: Type.INTEGER },
            fat: { type: Type.INTEGER },
          },
          required: ['is_food', 'dish_name', 'calories', 'protein', 'carbs', 'fat'],
        },
      },
    };

    const response = await callGeminiWithBackoff(ai, requestConfig, 3, 1000);
    const parsed = JSON.parse(response.text);
    res.json(parsed);
  } catch (err) {
    console.error('Gemini Analysis Error (Final):', err);
    res.status(503).json({ 
      error: 'The AI service is temporarily busy. Please try scanning again shortly.' 
    });
  }
});

// 4. Save meal to user_history
app.post('/api/history', async (req, res) => {
  const { user_name, dish_name, calories, protein, carbs, fat } = req.body;

  try {
    await db.execute({
      sql: `INSERT INTO user_history (user_name, created_at, dish_name, calories, protein, carbs, fat) 
            VALUES (?, datetime('now'), ?, ?, ?, ?, ?)`,
      args: [user_name, dish_name, calories, protein, carbs, fat],
    });
    res.status(201).json({ success: true });
  } catch (err) {
    console.error('Save history error:', err);
    res.status(500).json({ error: 'Failed to save meal record' });
  }
});

// 5. Get entire history for a user
app.get('/api/history/:username', async (req, res) => {
  const { username } = req.params;
  try {
    const result = await db.execute({
      sql: `SELECT user_name, created_at, dish_name, calories, protein, carbs, fat 
            FROM user_history 
            WHERE user_name = ? 
            ORDER BY created_at DESC`,
      args: [username],
    });
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch history' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`App running on port ${PORT}`));
