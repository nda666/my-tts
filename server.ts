import { join } from 'path';
import { Database } from 'bun:sqlite';

const PORT = process.env.PORT || 3001;
const NVIDIA_NIM_API_KEY = process.env.NVIDIA_NIM_API_KEY;
const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY;
const ELEVENLABS_API_KEY = process.env.ELEVENLABS_API_KEY;

console.log('API Keys status:');
console.log('- NVIDIA NIM API Key:', NVIDIA_NIM_API_KEY ? 'Present' : 'Missing');
console.log('- OpenRouter API Key:', OPENROUTER_API_KEY ? 'Present' : 'Missing');
console.log('- ElevenLabs API Key:', ELEVENLABS_API_KEY ? 'Present' : 'Missing');

// ─── SQLite: Custom Models DB ─────────────────────────────────────────────────
const db = new Database('models.db', { create: true });
db.run(`
  CREATE TABLE IF NOT EXISTS custom_models (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    provider TEXT    NOT NULL CHECK(provider IN ('openrouter','nvidia')),
    model_id TEXT    NOT NULL,
    name     TEXT    NOT NULL,
    UNIQUE(provider, model_id)
  )
`);
console.log('SQLite database ready: models.db');

const server = Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname;

    // CORS Headers
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    };

    if (req.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    // 0. Custom Models CRUD ─────────────────────────────────────────────────

    // GET /api/models — ambil semua custom models (dikelompokkan per provider)
    if (path === '/api/models' && req.method === 'GET') {
      const rows = db.query('SELECT * FROM custom_models ORDER BY provider, name').all() as {
        id: number; provider: string; model_id: string; name: string;
      }[];
      return Response.json(rows, { headers: corsHeaders });
    }

    // POST /api/models — tambah custom model
    if (path === '/api/models' && req.method === 'POST') {
      try {
        const body = await req.json() as { provider: string; model_id: string; name: string };
        if (!body.provider || !body.model_id || !body.name) {
          return new Response('provider, model_id, dan name wajib diisi', { status: 400, headers: corsHeaders });
        }
        const stmt = db.prepare('INSERT INTO custom_models (provider, model_id, name) VALUES (?, ?, ?)');
        const result = stmt.run(body.provider, body.model_id.trim(), body.name.trim()) as { lastInsertRowid: number };
        return Response.json({ id: result.lastInsertRowid, ...body }, { headers: corsHeaders });
      } catch (err: any) {
        const isDuplicate = err.message?.includes('UNIQUE');
        return new Response(
          JSON.stringify({ error: isDuplicate ? 'Model ID sudah ada untuk provider ini' : err.message }),
          { status: isDuplicate ? 409 : 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
    }

    // DELETE /api/models/:id — hapus custom model
    if (path.startsWith('/api/models/') && req.method === 'DELETE') {
      const id = parseInt(path.split('/').pop() ?? '');
      if (isNaN(id)) return new Response('ID tidak valid', { status: 400, headers: corsHeaders });
      db.run('DELETE FROM custom_models WHERE id = ?', [id]);
      return Response.json({ ok: true }, { headers: corsHeaders });
    }

    // 1. STT: Transcribe Audio endpoint
    if (path === '/api/transcribe' && req.method === 'POST') {
      try {
        const formData = await req.formData();
        const audioFile = formData.get('audio') as File;
        const sttProvider = formData.get('stt_provider') || 'nvidia';

        if (!audioFile) {
          return new Response('No audio file provided', { status: 400, headers: corsHeaders });
        }

        // Convert file to arrayBuffer/buffer for forwarding
        const audioBuffer = await audioFile.arrayBuffer();

        // Providers branch
        if (sttProvider === 'nvidia') {
          if (!NVIDIA_NIM_API_KEY) {
            return new Response('NVIDIA NIM API key is not configured', { status: 500, headers: corsHeaders });
          }

          // Format multipart body for Nvidia Whisper NIM
          const nvFormData = new FormData();
          // Convert audio buffer into a File object with proper name and MIME type for Nvidia API
          const filePayload = new File([audioBuffer], 'audio.wav', { type: 'audio/wav' });
          nvFormData.append('file', filePayload);
          nvFormData.append('model', 'nvidia/whisper-large-v3');
          nvFormData.append('language', 'en'); // Auto or default

          console.log('Sending transcription request to NVIDIA NIM...');
          const response = await fetch('https://integrate.api.nvidia.com/v1/audio/transcriptions', {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${NVIDIA_NIM_API_KEY}`
            },
            body: nvFormData
          });

          if (!response.ok) {
            const errorDetails = await response.text();
            console.error('NVIDIA NIM Error details:', errorDetails);
            throw new Error(`NVIDIA NIM returned status ${response.status}: ${errorDetails}`);
          }

          const result = await response.json() as { text: string };
          console.log('NVIDIA NIM transcription result:', result.text);
          return Response.json(result, { headers: corsHeaders });

        } else {
          // ElevenLabs STT
          if (!ELEVENLABS_API_KEY) {
            return new Response('ElevenLabs API key is not configured', { status: 500, headers: corsHeaders });
          }

          const elFormData = new FormData();
          const filePayload = new File([audioBuffer], 'audio.mp3', { type: 'audio/mp3' });
          elFormData.append('file', filePayload);
          elFormData.append('model_id', 'scribe_v1');

          console.log('Sending transcription request to ElevenLabs...');
          const response = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
            method: 'POST',
            headers: {
              'xi-api-key': ELEVENLABS_API_KEY
            },
            body: elFormData
          });

          if (!response.ok) {
            const errorDetails = await response.text();
            console.error('ElevenLabs STT Error details:', errorDetails);
            throw new Error(`ElevenLabs STT returned status ${response.status}: ${errorDetails}`);
          }

          const result = await response.json() as { text: string };
          console.log('ElevenLabs STT transcription result:', result.text);
          return Response.json(result, { headers: corsHeaders });
        }

      } catch (err: any) {
        console.error('Transcription API failure:', err);
        return new Response(JSON.stringify({ error: err.message }), { 
          status: 500, 
          headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
        });
      }
    }

    // 2. Chat Completions endpoint (OpenRouter / NVIDIA NIM)
    if (path === '/api/chat' && req.method === 'POST') {
      try {
        const body = await req.json() as { messages: any[]; model?: string; provider?: string };
        const model = body.model || 'google/gemma-2-9b-it:free';
        const provider = body.provider || 'openrouter';

        if (provider === 'nvidia') {
          // --- NVIDIA NIM (OpenAI-compatible) ---
          if (!NVIDIA_NIM_API_KEY) {
            return new Response('NVIDIA NIM API key is not configured', { status: 500, headers: corsHeaders });
          }

          console.log(`Sending chat completion request to NVIDIA NIM using model: ${model}...`);
          const response = await fetch('https://integrate.api.nvidia.com/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${NVIDIA_NIM_API_KEY}`,
            },
            body: JSON.stringify({
              model: model,
              messages: body.messages,
              max_tokens: 1024,
            })
          });

          if (!response.ok) {
            const errorDetails = await response.text();
            console.error('NVIDIA NIM Chat Error:', errorDetails, 'models', model);
            throw new Error(`NVIDIA NIM returned status ${response.status}: ${errorDetails}`);
          }

          const data = await response.json() as any;
          const replyText = data.choices?.[0]?.message?.content || '';
          console.log('NVIDIA NIM answer generated successfully.');
          return Response.json({ text: replyText }, { headers: corsHeaders });

        } else {
          // --- OpenRouter ---
          if (!OPENROUTER_API_KEY) {
            return new Response('OpenRouter API key is not configured', { status: 500, headers: corsHeaders });
          }

          console.log(`Sending chat completion request to OpenRouter using model: ${model}...`);
          const response = await fetch('https://openrouter.ai/api/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${OPENROUTER_API_KEY}`,
              'HTTP-Referer': 'http://localhost:3001',
              'X-Title': 'Antigravity Voice Assistant'
            },
            body: JSON.stringify({
              model: model,
              messages: body.messages
            })
          });

          if (!response.ok) {
            const errorDetails = await response.text();
            console.error('OpenRouter Error details:', errorDetails);
            throw new Error(`OpenRouter returned status ${response.status}: ${errorDetails}`);
          }

          const data = await response.json() as any;
          const replyText = data.choices?.[0]?.message?.content || '';
          console.log('OpenRouter answer generated successfully.');
          return Response.json({ text: replyText }, { headers: corsHeaders });
        }

      } catch (err: any) {
        console.error('Chat completions API failure:', err);
        return new Response(JSON.stringify({ error: err.message }), { 
          status: 500, 
          headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
        });
      }
    }

    // 3. Speech Synthesis (TTS) endpoint (ElevenLabs)
    if (path === '/api/synthesize' && req.method === 'POST') {
      try {
        if (!ELEVENLABS_API_KEY) {
          return new Response('ElevenLabs API key is not configured', { status: 500, headers: corsHeaders });
        }

        const body = await req.json() as { text: string; voiceId?: string };
        const voiceId = body.voiceId || '21m00Tcm4TlvDq8ikWAM'; // Rachel

        console.log(`Synthesizing text to speech using ElevenLabs (Voice ID: ${voiceId})...`);
        const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'xi-api-key': ELEVENLABS_API_KEY
          },
          body: JSON.stringify({
            text: body.text,
            model_id: 'eleven_multilingual_v2', // Multilingual high quality model
            language_code: 'id',
            apply_text_normalization: 'on',
            voice_settings: {
              stability: 0.5,
              similarity_boost: 0.75,
              speed: 1.2 // 20% lebih cepat
            }
          })
        });

        if (!response.ok) {
          const errorDetails = await response.text();
          console.error('ElevenLabs TTS Error details:', errorDetails);
          throw new Error(`ElevenLabs TTS returned status ${response.status}: ${errorDetails}`);
        }

        // Return the audio stream directly to the client
        const audioBuffer = await response.arrayBuffer();
        console.log('Audio synthesized, streaming to client...');
        return new Response(audioBuffer, {
          headers: {
            ...corsHeaders,
            'Content-Type': 'audio/mpeg'
          }
        });

      } catch (err: any) {
        console.error('Speech synthesis API failure:', err);
        return new Response(JSON.stringify({ error: err.message }), { 
          status: 500, 
          headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
        });
      }
    }

    // 4. Fetch available voices endpoint (ElevenLabs)
    if (path === '/api/voices' && req.method === 'GET') {
      try {
        if (!ELEVENLABS_API_KEY) {
          return new Response('ElevenLabs API key is not configured', { status: 500, headers: corsHeaders });
        }

        console.log('Fetching voices from ElevenLabs v2/voices...');
        const response = await fetch('https://api.elevenlabs.io/v2/voices', {
          headers: {
            'xi-api-key': ELEVENLABS_API_KEY
          }
        });

        if (!response.ok) {
          const errText = await response.text();
          throw new Error(`ElevenLabs returned status ${response.status}: ${errText}`);
        }

        const data = await response.json();
        return Response.json(data, { headers: corsHeaders });
      } catch (err: any) {
        console.warn('Failed to fetch ElevenLabs voices dynamically:', err.message);
        console.log('Returning fallback list of Indonesian and premade voices.');
        
        // Curated fallback including verified working premade voices and Indonesian voice IDs
        const fallbackData = {
          voices: [
            // Verified working free premade voices (which support Indonesian natively via Multilingual v2)
            { voice_id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah/Bella', category: 'premade', verified_languages: [{ language: 'id' }] },
            { voice_id: 'Xb7hH8MSUJpSbSDYk0k2', name: 'Alice', category: 'premade', verified_languages: [{ language: 'id' }] },
            { voice_id: 'pNInz6obpgDQGcFmaJgB', name: 'Adam', category: 'premade', verified_languages: [{ language: 'id' }] },
            { voice_id: 'ErXwobaYiN019PkySvjV', name: 'Antoni', category: 'premade', verified_languages: [{ language: 'id' }] },
            { voice_id: 'IKne3meq5aSn9XLyUdCD', name: 'Charlie', category: 'premade', verified_languages: [{ language: 'id' }] },
            { voice_id: 'VR6AewLTigWG4xSOukaG', name: 'Arnold', category: 'premade', verified_languages: [{ language: 'id' }] },
            
            // Indonesian-labeled voices (if they have been added to the workspace)
            { voice_id: 'yLyL4E4r0QfLyYpCwPir', name: 'Sikedewi (Indonesian)', category: 'cloned/shared', verified_languages: [{ language: 'id' }] },
            { voice_id: 'I7sakys8pBZ1Z5f0UhT9', name: 'Putri Maharani (Indonesian)', category: 'cloned/shared', verified_languages: [{ language: 'id' }] },
            { voice_id: 'vkW2LzXraZVeZ5G7Yv7c', name: 'Dila (Indonesian Accent)', category: 'cloned/shared', verified_languages: [{ language: 'id' }] },
            { voice_id: 'P4vDdU2QH4BSVqmloa3S', name: 'Anita Jawa (Indonesian Accent)', category: 'cloned/shared', verified_languages: [{ language: 'id' }] },
            { voice_id: '2vWyCz46C1DzMIf4aE0n', name: 'Youvandra Febrial (Indonesian)', category: 'cloned/shared', verified_languages: [{ language: 'id' }] },
            { voice_id: 'gP7FRCgEZ8Lr3rnyGgpw', name: 'Andra (Indonesian Accent)', category: 'cloned/shared', verified_languages: [{ language: 'id' }] },
            { voice_id: '401JBh3qavLxL2CJfqvZ', name: 'Wibowo (Indonesian Accent)', category: 'cloned/shared', verified_languages: [{ language: 'id' }] },
            { voice_id: 'QblstfKg363M9dHO7soi', name: 'Garaudi (Indonesian Accent)', category: 'cloned/shared', verified_languages: [{ language: 'id' }] },
            { voice_id: 'F414PgPuQGviai32J141', name: 'Hendro Atmoko (Indonesian Accent)', category: 'cloned/shared', verified_languages: [{ language: 'id' }] }
          ]
        };
        return Response.json(fallbackData, { headers: corsHeaders });
      }
    }

    // 5. Serving Frontend static assets and JS build file
    if (path === '/' || path === '/index.html') {
      return new Response(Bun.file('./index.html'), {
        headers: { 'Content-Type': 'text/html' }
      });
    }

    // Serve Vite build output (production only)
    // In development, Vite dev server handles frontend at port 5173

    // Serve other compiled assets if any
    const localFile = Bun.file(join('.', path));
    if (await localFile.exists()) {
      return new Response(localFile);
    }

    // Fallback: 404
    return new Response('Not Found', { status: 404 });
  }
});

console.log(`Server started successfully at http://localhost:${server.port}`);
