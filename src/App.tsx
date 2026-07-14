import React, { useState, useEffect, useRef } from 'react';
import {
  Layout,
  Typography,
  Card,
  Button,
  Select,
  Space,
  Input,
  List,
  Tag,
  Badge,
  ConfigProvider,
  theme,
  message,
  Spin,
  Divider,
  Tooltip,
  Switch,
  Modal,
  Form,
  Popconfirm,
  Flex
} from 'antd';
import {
  AudioOutlined,
  AudioMutedOutlined,
  SendOutlined,
  SoundOutlined,
  ReloadOutlined,
  CustomerServiceOutlined,
  RobotOutlined,
  UserOutlined,
  SettingOutlined,
  GlobalOutlined,
  LoadingOutlined,
  SoundFilled,
  MutedFilled,
  PlusOutlined,
  DeleteOutlined
} from '@ant-design/icons';

const { Header, Content, Footer } = Layout;
const { Title, Text, Paragraph } = Typography;
const { TextArea } = Input;

interface MessageItem {
  id: string;
  sender: 'user' | 'ai';
  text: string;
  timestamp: string;
  audioUrl?: string;
  isLoadingAudio?: boolean;
}

interface Voice {
  voice_id: string;
  name: string;
  category: string;
}

interface CustomModel {
  id: number;
  provider: 'openrouter' | 'nvidia';
  model_id: string;
  name: string;
}

export default function App() {
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [inputText, setInputText] = useState('');
  const [selectedVoice, setSelectedVoice] = useState('EXAVITQu4vr4xnSDxMaL'); // Sarah/Bella voice as default
  const [voices, setVoices] = useState<Voice[]>([
    { voice_id: 'EXAVITQu4vr4xnSDxMaL', name: 'Sarah/Bella (Female)', category: 'premade' },
    { voice_id: 'Xb7hH8MSUJpSbSDYk0k2', name: 'Alice (Female)', category: 'premade' },
    { voice_id: 'pNInz6obpgDQGcFmaJgB', name: 'Adam (Male)', category: 'premade' },
    { voice_id: 'ErXwobaYiN019PkySvjV', name: 'Antoni (Male)', category: 'premade' },
    { voice_id: 'IKne3meq5aSn9XLyUdCD', name: 'Charlie (Male)', category: 'premade' },
    { voice_id: 'VR6AewLTigWG4xSOukaG', name: 'Arnold (Male)', category: 'premade' }
  ]);
  const [selectedProvider, setSelectedProvider] = useState<'openrouter' | 'nvidia'>('openrouter');
  const [selectedModel, setSelectedModel] = useState('tencent/hy3:free');
  const [customModels, setCustomModels] = useState<CustomModel[]>([]);
  const [addModelOpen, setAddModelOpen] = useState(false);
  const [addModelLoading, setAddModelLoading] = useState(false);
  const [form] = Form.useForm();

  const builtinModelOptions = {
    openrouter: [
      { value: 'tencent/hy3:free', label: 'Tencent HY3 (Free)' },
      { value: 'meta-llama/llama-3-8b-instruct:free', label: 'Llama 3 8B IT (Free)' },
      { value: 'google/gemma-2-9b-it:free', label: 'Gemma 2 9B IT (Free)' },
      { value: 'openai/gpt-4o-mini', label: 'GPT-4o Mini' },
      { value: 'anthropic/claude-3.5-sonnet', label: 'Claude 3.5 Sonnet' },
    ],
    nvidia: [
      { value: 'meta/llama-3.1-8b-instruct', label: 'Llama 3.1 8B Instruct' },
      { value: 'meta/llama-3.1-70b-instruct', label: 'Llama 3.1 70B Instruct' },
      { value: 'meta/llama-3.3-70b-instruct', label: 'Llama 3.3 70B Instruct' },
      { value: 'mistralai/mistral-7b-instruct-v0.3', label: 'Mistral 7B Instruct' },
      { value: 'mistralai/mixtral-8x7b-instruct-v0.1', label: 'Mixtral 8x7B Instruct' },
      { value: 'microsoft/phi-3-mini-128k-instruct', label: 'Phi-3 Mini 128K' },
      { value: 'google/gemma-2-9b-it', label: 'Gemma 2 9B IT' },
      { value: 'nvidia/llama-3.1-nemotron-70b-instruct', label: 'Nemotron 70B Instruct' },
    ],
  };

  // Gabungkan builtin + custom models untuk provider aktif
  const allModelOptions = (provider: 'openrouter' | 'nvidia') => [
    ...builtinModelOptions[provider],
    ...customModels
      .filter(m => m.provider === provider)
      .map(m => ({ value: m.model_id, label: m.name, customId: m.id })),
  ];
  const [isRecording, setIsRecording] = useState(false);
  const [recordDuration, setRecordDuration] = useState(0);
  const [isProcessing, setIsProcessing] = useState(false);
  const [sttProvider, setSttProvider] = useState<'nvidia' | 'elevenlabs'>('elevenlabs');
  const [audioEnabled, setAudioEnabled] = useState(true);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<any>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Fetch custom models dari SQLite
  const fetchCustomModels = () => {
    fetch('/api/models')
      .then(r => r.json())
      .then((data: CustomModel[]) => setCustomModels(data))
      .catch(err => console.warn('Gagal fetch custom models:', err));
  };

  // Tambah custom model ke DB
  const addCustomModel = async (values: { provider: string; model_id: string; name: string }) => {
    setAddModelLoading(true);
    try {
      const res = await fetch('/api/models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(values),
      });
      if (!res.ok) {
        const err = await res.json() as { error: string };
        throw new Error(err.error);
      }
      message.success('Model berhasil ditambahkan');
      form.resetFields();
      setAddModelOpen(false);
      fetchCustomModels();
    } catch (err: any) {
      message.error(err.message || 'Gagal menambahkan model');
    } finally {
      setAddModelLoading(false);
    }
  };

  // Hapus custom model
  const deleteCustomModel = async (id: number) => {
    try {
      await fetch(`/api/models/${id}`, { method: 'DELETE' });
      message.success('Model dihapus');
      // Jika model yang aktif dihapus, reset ke builtin pertama
      const deleted = customModels.find(m => m.id === id);
      if (deleted && selectedModel === deleted.model_id) {
        setSelectedModel(builtinModelOptions[selectedProvider][0]?.value ?? '');
      }
      fetchCustomModels();
    } catch {
      message.error('Gagal menghapus model');
    }
  };


  // Fetch ElevenLabs voices on mount
  useEffect(() => {
    fetchCustomModels();
  }, []);

  useEffect(() => {
    fetch('/api/voices')
      .then(res => res.json())
      .then(data => {
        if (data && Array.isArray(data.voices)) {
          const processedVoices = data.voices.map((v: any) => {
            // Only allow premade voices or those explicitly marked as free_users_allowed
            const isFree = v.category === 'premade' || v.sharing?.free_users_allowed === true;
            if (!isFree) return null;

            // Check if voice name, description, labels, or verified_languages indicate Indonesian
            const isIndonesian =
              v.name.toLowerCase().includes('indonesia') ||
              v.name.toLowerCase().includes('jawa') ||
              (v.description && v.description.toLowerCase().includes('indonesia')) ||
              (v.labels && Object.values(v.labels).some((lbl: any) => lbl.toLowerCase().includes('indonesia'))) ||
              (v.verified_languages && v.verified_languages.some((l: any) =>
                l.language.toLowerCase() === 'id' ||
                l.language.toLowerCase().includes('indonesia') ||
                l.language.toLowerCase().includes('javanese')
              ));

            return {
              voice_id: v.voice_id,
              name: `${v.name}${isIndonesian ? ' 🇮🇩' : ''}`,
              category: v.category || 'Custom',
              isIndonesian: !!isIndonesian
            };
          }).filter((v: any): v is NonNullable<typeof v> => v !== null);

          // Sort so Indonesian voices are at the very top
          processedVoices.sort((a, b) => (b.isIndonesian ? 1 : 0) - (a.isIndonesian ? 1 : 0));

          setVoices(processedVoices);

          // Auto-select the first Indonesian voice if available
          const firstIndo = processedVoices.find(v => v.isIndonesian);
          if (firstIndo) {
            setSelectedVoice(firstIndo.voice_id);
          } else if (processedVoices.length > 0) {
            setSelectedVoice(processedVoices[0].voice_id);
          }
        }
      })
      .catch(err => {
        console.warn('ElevenLabs voices fetch failed, using default list:', err);
      });
  }, []);

  // Scroll to bottom of chat when message list updates
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Handle Recording Timer
  useEffect(() => {
    if (isRecording) {
      setRecordDuration(0);
      timerRef.current = setInterval(() => {
        setRecordDuration(prev => prev + 1);
      }, 1000);
    } else {
      if (timerRef.current) clearInterval(timerRef.current);
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [isRecording]);

  const formatDuration = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const remainSecs = secs % 60;
    return `${mins.toString().padStart(2, '0')}:${remainSecs.toString().padStart(2, '0')}`;
  };

  // Start recording audio
  const startRecording = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioChunksRef.current = [];
      const options = { mimeType: 'audio/webm' };
      const mediaRecorder = new MediaRecorder(stream, options);

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        // Stop all track streams to release microphone
        stream.getTracks().forEach(track => track.stop());
        await processAudioInput(audioBlob);
      };

      mediaRecorderRef.current = mediaRecorder;
      mediaRecorder.start();
      setIsRecording(true);
      message.success('Recording started...');
    } catch (err) {
      console.error('Microphone access error:', err);
      message.error('Failed to access microphone. Please check system permissions.');
    }
  };

  // Stop recording audio
  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
    }
  };

  // Send audio file to server for Transcription -> LLM -> TTS pipeline
  const processAudioInput = async (audioBlob: Blob) => {
    setIsProcessing(true);
    const hideLoading = message.loading('Transcribing audio with Nvidia NIM...', 0);

    try {
      const formData = new FormData();
      formData.append('audio', audioBlob, 'speech.webm');
      formData.append('stt_provider', sttProvider);

      const transcribeRes = await fetch('/api/transcribe', {
        method: 'POST',
        body: formData,
      });

      if (!transcribeRes.ok) {
        throw new Error(await transcribeRes.text() || 'Failed to transcribe audio.');
      }

      const { text } = await transcribeRes.json();
      hideLoading();

      if (!text || text.trim() === '') {
        message.warning('Could not detect any speech. Please try speaking clearly.');
        setIsProcessing(false);
        return;
      }

      // Add user speech to chat
      await sendTextMessage(text);
    } catch (err: any) {
      hideLoading();
      console.error(err);
      message.error(`Audio processing failed: ${err.message}`);
      setIsProcessing(false);
    }
  };

  // Process text messages
  const sendTextMessage = async (text: string) => {
    if (!text.trim()) return;

    const userMsg: MessageItem = {
      id: Date.now().toString(),
      sender: 'user',
      text: text,
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    setMessages(prev => [...prev, userMsg]);
    setInputText('');
    setIsProcessing(true);

    const chatHistory = [...messages, userMsg].map(m => ({
      role: m.sender === 'user' ? 'user' : 'assistant',
      content: m.text
    }));

    const hideLoading = message.loading('Generating response from AI...', 0);

    try {
      // 1. Get response from OpenRouter
      const response = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: chatHistory,
          model: selectedModel,
          provider: selectedProvider
        })
      });

      if (!response.ok) {
        throw new Error(await response.text() || 'Failed to generate AI response.');
      }

      const { text: aiText } = await response.json();
      hideLoading();

      const aiMsgId = (Date.now() + 1).toString();
      const aiMsg: MessageItem = {
        id: aiMsgId,
        sender: 'ai',
        text: aiText,
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        isLoadingAudio: audioEnabled
      };

      setMessages(prev => [...prev, aiMsg]);

      // 2. Synthesize TTS (hanya jika audio enabled)
      if (audioEnabled) {
        await synthesizeVoice(aiMsgId, aiText);
      }
    } catch (err: any) {
      hideLoading();
      console.error(err);
      message.error(`Error: ${err.message}`);
    } finally {
      setIsProcessing(false);
    }
  };

  // Synthesize Text to Speech using ElevenLabs
  const synthesizeVoice = async (msgId: string, text: string) => {
    setMessages(prev => prev.map(m => m.id === msgId ? { ...m, isLoadingAudio: true } : m));

    try {
      const res = await fetch('/api/synthesize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text,
          voiceId: selectedVoice
        })
      });

      if (!res.ok) {
        throw new Error('Speech synthesis failed');
      }

      const audioBlob = await res.blob();
      const audioUrl = URL.createObjectURL(audioBlob);

      setMessages(prev => prev.map(m => m.id === msgId ? { ...m, audioUrl, isLoadingAudio: false } : m));

      // Auto-play the audio
      const audio = new Audio(audioUrl);
      audio.play().catch(e => console.warn('Autoplay prevented by browser:', e));
    } catch (err) {
      console.error('TTS error:', err);
      message.error('Failed to synthesize speech.');
      setMessages(prev => prev.map(m => m.id === msgId ? { ...m, isLoadingAudio: false } : m));
    }
  };

  const playAudio = (url: string) => {
    const audio = new Audio(url);
    audio.play().catch(err => {
      console.error('Audio playback failed:', err);
      message.error('Audio playback failed.');
    });
  };

  return (
    <ConfigProvider
      theme={{
        algorithm: theme.darkAlgorithm,
        token: {
          colorPrimary: '#6366f1', // Beautiful Indigo
          borderRadius: 8,
          colorBgContainer: '#111827',
          colorBgLayout: '#070a13',
          fontFamily: 'Inter, sans-serif',
        },
      }}
    >
      <Layout style={{ minHeight: '100vh', position: 'relative', overflow: 'hidden' }}>
        {/* Colorful glowing background circles */}
        <div className="bg-glow-1" style={{ top: '10%', left: '5%' }}></div>
        <div className="bg-glow-2" style={{ bottom: '15%', right: '5%' }}></div>

        <Header className="glass-panel" style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '0 24px',
          height: '70px',
          margin: '16px 24px 0 24px',
          zIndex: 10
        }}>
          <Space align="center">
            <CustomerServiceOutlined style={{ fontSize: '26px', color: '#6366f1' }} />
            <div>
              <Title level={4} style={{ margin: 0, fontFamily: 'Outfit, sans-serif', fontWeight: 700 }}>
                Antigravity AI
              </Title>
              <Text type="secondary" style={{ fontSize: '12px' }}>STT & TTS Orchestrator</Text>
            </div>
          </Space>

          <Space size="large">
            <Space>
              <Badge status="processing" color="cyan" text={<Text style={{ fontSize: '12px' }}>Nvidia NIM</Text>} />
              <Badge status="processing" color="purple" text={<Text style={{ fontSize: '12px' }}>OpenRouter</Text>} />
              <Badge status="processing" color="green" text={<Text style={{ fontSize: '12px' }}>ElevenLabs</Text>} />
            </Space>
          </Space>
        </Header>

        <Content style={{ padding: '24px', display: 'flex', flexDirection: 'column', height: 'calc(100vh - 160px)', zIndex: 10 }}>
          <div style={{ display: 'flex', gap: '24px', flex: 1, minHeight: 0 }}>
            {/* Sidebar Configurations */}
            <Card className="glass-panel" style={{ width: '320px', display: 'flex', flexDirection: 'column' }}>
              <Space direction="vertical" size="large" style={{ width: '100%' }}>
                <div>
                  <Title level={5} style={{ margin: '0 0 12px 0', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <SettingOutlined /> System Settings
                  </Title>
                  <Divider style={{ margin: '8px 0 16px 0' }} />
                </div>

                <div>
                  <Text strong style={{ display: 'block', marginBottom: '8px' }}>Speech To Text (STT)</Text>
                  <Select
                    value={sttProvider}
                    onChange={(val) => setSttProvider(val)}
                    style={{ width: '100%' }}
                    options={[
                      { value: 'elevenlabs', label: 'ElevenLabs STT (Multilingual)' },
                      { value: 'nvidia', label: 'Nvidia NIM (Whisper Large v3)' },

                    ]}
                  />
                </div>

                <div>
                  <Text strong style={{ display: 'block', marginBottom: '8px' }}>AI Provider</Text>
                  <Select
                    value={selectedProvider}
                    onChange={(val) => {
                      setSelectedProvider(val);
                      // Reset ke model pertama dari provider baru
                      setSelectedModel(builtinModelOptions[val][0]?.value ?? '');
                    }}
                    style={{ width: '100%' }}
                    options={[
                      { value: 'openrouter', label: '🌐 OpenRouter' },
                      { value: 'nvidia', label: '🟢 NVIDIA NIM' },
                    ]}
                  />
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <Text strong>AI Model</Text>
                    <Tooltip title="Tambah model custom">
                      <Button
                        type="text"
                        size="small"
                        icon={<PlusOutlined />}
                        onClick={() => {
                          form.setFieldValue('provider', selectedProvider);
                          setAddModelOpen(true);
                        }}
                        style={{ color: '#6366f1', padding: '0 6px', height: '22px' }}
                      />
                    </Tooltip>
                  </div>
                  <Select
                    value={selectedModel}
                    onChange={(val) => setSelectedModel(val)}
                    style={{ width: '100%' }}
                    optionRender={(option) => {
                      const custom = customModels.find(
                        m => m.model_id === option.value && m.provider === selectedProvider
                      );
                      return (
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {option.label}
                          </span>
                          {custom && (
                            <Popconfirm
                              title="Hapus model ini?"
                              onConfirm={(e) => { e?.stopPropagation(); deleteCustomModel(custom.id); }}
                              onPopupClick={(e) => e.stopPropagation()}
                              okText="Hapus"
                              cancelText="Batal"
                              okButtonProps={{ danger: true }}
                            >
                              <DeleteOutlined
                                onClick={(e) => e.stopPropagation()}
                                style={{ color: '#ef4444', marginLeft: 8, fontSize: 12, flexShrink: 0 }}
                              />
                            </Popconfirm>
                          )}
                        </div>
                      );
                    }}
                    options={allModelOptions(selectedProvider)}
                  />
                </div>

                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                    <Text strong>Voice Model (ElevenLabs)</Text>
                    <Tooltip title={audioEnabled ? 'Matikan Audio' : 'Nyalakan Audio'}>
                      <Switch
                        size="small"
                        checked={audioEnabled}
                        onChange={setAudioEnabled}
                        checkedChildren={<SoundFilled />}
                        unCheckedChildren={<MutedFilled />}
                        style={{ background: audioEnabled ? '#6366f1' : undefined }}
                      />
                    </Tooltip>
                  </div>
                  <Select
                    value={selectedVoice}
                    onChange={(val) => setSelectedVoice(val)}
                    style={{ width: '100%', opacity: audioEnabled ? 1 : 0.4, transition: 'opacity 0.2s' }}
                    disabled={!audioEnabled}
                    options={voices.map(v => ({ value: v.voice_id, label: v.name }))}
                  />
                </div>
              </Space>
            </Card>

            {/* Main Chat Hub */}
            <Card className="glass-panel" style={{ flex: 1, display: 'flex', flexDirection: 'column' }} bodyStyle={{ display: 'flex', flexDirection: 'column', flex: 1, padding: '20px', minHeight: 0 }}>
              {/* Chat Message Window */}
              <div style={{ flex: 1, overflowY: 'auto', paddingRight: '8px', marginBottom: '16px' }}>
                {messages.length === 0 ? (
                  <div style={{ height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', opacity: 0.5, textAlign: 'center', padding: '0 40px' }}>
                    <RobotOutlined style={{ fontSize: '48px', color: '#6366f1', marginBottom: '16px' }} />
                    <Title level={4}>Voice Assistant Ready</Title>
                    <Paragraph>
                      Press and hold the record button to speak, or type a message below. The assistant will answer using LLM processing and read the response back to you automatically.
                    </Paragraph>
                  </div>
                ) : (
                  <List
                    dataSource={messages}
                    renderItem={(item) => (
                      <List.Item style={{ border: 'none', padding: '12px 0', justifyContent: item.sender === 'user' ? 'flex-end' : 'flex-start' }}>
                        <div style={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: item.sender === 'user' ? 'flex-end' : 'flex-start',
                          maxWidth: '75%'
                        }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '4px' }}>
                            {item.sender === 'ai' ? (
                              <Tag color="purple" icon={<RobotOutlined />}>AI Assistant</Tag>
                            ) : (
                              <Tag color="blue" icon={<UserOutlined />}>You</Tag>
                            )}
                            <Text type="secondary" style={{ fontSize: '10px' }}>{item.timestamp}</Text>
                          </div>

                          <div style={{
                            padding: '12px 16px',
                            borderRadius: '12px',
                            background: item.sender === 'user' ? '#312e81' : '#1e1b4b',
                            border: item.sender === 'user' ? '1px solid #4338ca' : '1px solid #312e81',
                            color: '#fff',
                            boxShadow: '0 4px 6px -1px rgba(0, 0, 0, 0.1)'
                          }}>
                            <Paragraph style={{ margin: 0, color: '#f3f4f6', whiteSpace: 'pre-wrap' }}>
                              {item.text}
                            </Paragraph>

                            {item.sender === 'ai' && (
                              <div style={{ marginTop: '10px', display: 'flex', alignItems: 'center', gap: '8px' }}>
                                {item.isLoadingAudio ? (
                                  <Space size="small">
                                    <Spin indicator={<LoadingOutlined style={{ fontSize: 14 }} spin />} />
                                    <Text type="secondary" style={{ fontSize: '11px' }}>Synthesizing voice...</Text>
                                  </Space>
                                ) : item.audioUrl ? (
                                  <Button
                                    type="text"
                                    size="small"
                                    icon={<SoundOutlined style={{ color: '#818cf8' }} />}
                                    onClick={() => playAudio(item.audioUrl!)}
                                    style={{ padding: '0 8px', height: '24px', color: '#818cf8' }}
                                  >
                                    Replay Audio
                                  </Button>
                                ) : (
                                  <Button
                                    type="text"
                                    size="small"
                                    icon={<ReloadOutlined />}
                                    onClick={() => synthesizeVoice(item.id, item.text)}
                                    style={{ padding: '0 8px', height: '24px' }}
                                  >
                                    Synthesize
                                  </Button>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </List.Item>
                    )}
                  />
                )}
                <div ref={chatEndRef} />
              </div>

              {/* Input Action Controls */}
              <div style={{ borderTop: '1px solid rgba(255, 255, 255, 0.08)', paddingTop: '16px' }}>
                <Flex style={{ width: '100%', display: 'flex', flex: '1', gap: 15 }} align="end">
                  {/* Speech Recording Button */}
                  <Tooltip title={isRecording ? 'Click to Stop and Transcribe' : 'Record Voice'}>
                    <Button
                      type="primary"
                      shape="circle"
                      size="large"
                      danger={isRecording}
                      className={isRecording ? 'pulse-record' : ''}
                      icon={isRecording ? <AudioMutedOutlined /> : <AudioOutlined />}
                      onClick={isRecording ? stopRecording : startRecording}
                      disabled={isProcessing && !isRecording}
                      style={{
                        width: '52px',
                        height: '52px',
                        background: isRecording ? '#ef4444' : '#6366f1',
                        border: 'none'
                      }}
                    />
                  </Tooltip>

                  {isRecording && (
                    <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', height: '52px', paddingLeft: '8px' }}>
                      <Badge status="error" text={<Text style={{ color: '#ef4444', fontWeight: 600 }}>Recording...</Text>} />
                      <Text style={{ fontSize: '12px' }}>{formatDuration(recordDuration)}</Text>
                    </div>
                  )}

                  {!isRecording && (
                    <div style={{ display: 'flex', flex: 1, gap: '8px', width: '100%' }}>
                      <TextArea
                        placeholder="Type your prompt here..."
                        value={inputText}
                        onChange={(e) => setInputText(e.target.value)}
                        onPressEnter={(e) => {
                          if (!e.shiftKey) {
                            e.preventDefault();
                            sendTextMessage(inputText);
                          }
                        }}
                        autoSize={{ minRows: 2 }}
                        style={{ flex: 1, background: '#090d16', borderColor: 'rgba(255, 255, 255, 0.1)', color: '#fff' }}
                        disabled={isProcessing}
                      />
                      <Button
                        type="primary"
                        icon={<SendOutlined />}
                        onClick={() => sendTextMessage(inputText)}
                        disabled={!inputText.trim() || isProcessing}
                        style={{ height: 'auto', minWidth: 50 }}
                      />
                    </div>
                  )}
                </Flex>
              </div>
            </Card>
          </div>
        </Content>

        <Footer style={{ textAlign: 'center', background: 'transparent', zIndex: 10, padding: '12px 0 20px 0' }}>
          <Text type="secondary" style={{ fontSize: '12px' }}>
            Antigravity Voice Assistant ©2026. Made with Bun, React, and Ant Design.
          </Text>
        </Footer>
      </Layout>

      {/* Modal: Tambah Custom Model */}
      <Modal
        title="Tambah Model Custom"
        open={addModelOpen}
        onCancel={() => { setAddModelOpen(false); form.resetFields(); }}
        onOk={() => form.submit()}
        okText="Tambahkan"
        cancelText="Batal"
        confirmLoading={addModelLoading}
        okButtonProps={{ style: { background: '#6366f1', borderColor: '#6366f1' } }}
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={addCustomModel}
          style={{ marginTop: 16 }}
          initialValues={{ provider: selectedProvider }}
        >
          <Form.Item name="provider" label="Provider" rules={[{ required: true }]}>
            <Select
              options={[
                { value: 'openrouter', label: '🌐 OpenRouter' },
                { value: 'nvidia', label: '🟢 NVIDIA NIM' },
              ]}
            />
          </Form.Item>
          <Form.Item
            name="model_id"
            label="Model ID"
            rules={[{ required: true, message: 'Masukkan model ID' }]}
            extra={<span style={{ fontSize: 11, color: '#6b7280' }}>Contoh: meta/llama-3.1-8b-instruct atau mistralai/mistral-7b-instruct-v0.3</span>}
          >
            <Input placeholder="contoh: meta/llama-3.1-8b-instruct" />
          </Form.Item>
          <Form.Item
            name="name"
            label="Nama Tampilan"
            rules={[{ required: true, message: 'Masukkan nama tampilan' }]}
          >
            <Input placeholder="contoh: Llama 3.1 8B (Custom)" />
          </Form.Item>
        </Form>
      </Modal>
    </ConfigProvider>
  );
}
