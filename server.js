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

// Ensure tables exist matching your schema
async function initDb() {
  await db.execute(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);
  await db.execute(`
    CREATE TABLE IF NOT EXISTS user_history (
      user_name TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      dish_name TEXT,
      calories INTEGER,
      protein INTEGER,
      carbs INTEGER,
      fat INTEGER,
      CONSTRAINT username_foreignkey FOREIGN KEY (user_name) REFERENCES users(name)
    );
  `);
}
initDb().catch(console.error);

// 1. Get all profiles
app.get('/api/users', async (req, res) => {
  try {
    const result = await db.execute('SELECT name FROM users ORDER BY name ASC');
    res.json(result.rows.map(r => r.name));
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch profiles' });
  }
});

// 2. Create new profile
app.post('/api/users', async (req, res) => {
  const { name } = req.body;
  if (!name || !name.trim()) return res.status(400).json({ error: 'Name is required' });

  const trimmed = name.trim().toLowerCase();
  try {
    await db.execute({
      sql: 'INSERT INTO users (name) VALUES (?)',
      args: [trimmed],
    });
    res.status(201).json({ name: trimmed });
  } catch (err) {
    if (err.message?.includes('UNIQUE')) {
      return res.status(409).json({ error: 'Profile name already exists' });
    }
    res.status(500).json({ error: 'Failed to create user' });
  }
});

// 3. Analyze Image with Gemini Vision using Render ENV Key
app.post('/api/analyze', async (req, res) => {
  const { imageBase64 } = req.body;
  if (!imageBase64) return res.status(400).json({ error: 'Image is required' });

  try {
    const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
    const response = await ai.models.generateContent({
      model: 'gemini-3.6-flash',
      contents: [
        {
          role: 'user',
          parts: [
            { text: 'Analyze this food photo. Estimate total calories and macronutrients.' },
            { inlineData: { mimeType: 'image/jpeg', data: imageBase64 } },
          ],
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            dish_name: { type: Type.STRING },
            calories: { type: Type.INTEGER },
            protein: { type: Type.INTEGER },
            carbs: { type: Type.INTEGER },
            fat: { type: Type.INTEGER },
          },
          required: ['dish_name', 'calories', 'protein', 'carbs', 'fat'],
        },
      },
    });

    const parsed = JSON.parse(response.text);
    res.json(parsed);
  } catch (err) {
    console.error('Gemini Analysis Error:', err);
    res.status(500).json({ error: 'Failed to analyze meal' });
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
      args: [username.toLowerCase()],
    });
    res.json(result.rows);
  } catch (err) {
    res.status(500).json({ error: 'Failed to fetch history' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`App running on port ${PORT}`));
