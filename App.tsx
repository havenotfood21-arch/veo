
import React, { useState, useRef, useEffect, useCallback } from 'react';
import { splitAudio } from './services/audioService';
import { analyzeSegment } from './services/geminiService';
import { AudioSegment, ProcessingState, VIDEO_STYLES, EditStyle, ApiKeyInfo } from './types';
import { 
  CloudArrowUpIcon, 
  SparklesIcon, 
  ArrowDownTrayIcon,
  ExclamationCircleIcon,
  ClockIcon,
  DocumentDuplicateIcon,
  CodeBracketIcon,
  SwatchIcon,
  StopIcon,
  BoltIcon,
  KeyIcon,
  PlusIcon,
  TrashIcon,
  ShieldCheckIcon,
  NoSymbolIcon,
  ArrowPathIcon
} from '@heroicons/react/24/outline';

const LOCAL_STORAGE_KEYS = 'vprompt_api_keys';

export default function App() {
  const [file, setFile] = useState<File | null>(null);
  const [selectedStyle, setSelectedStyle] = useState<EditStyle>(VIDEO_STYLES[0]);
  const [segments, setSegments] = useState<AudioSegment[]>([]);
  const [processing, setProcessing] = useState<ProcessingState>({
    isSplitting: false,
    isAnalyzing: false,
    progress: 0,
    totalSegments: 0,
    completedSegments: 0,
  });
  const [error, setError] = useState<string | null>(null);
  const [viewJsonId, setViewJsonId] = useState<string | null>(null);
  const [apiKeys, setApiKeys] = useState<ApiKeyInfo[]>([]);
  const [newKeyInput, setNewKeyInput] = useState('');
  const [showKeyManager, setShowKeyManager] = useState(false);
  const [isWaitingForKeys, setIsWaitingForKeys] = useState(false);
  
  const fileInputRef = useRef<HTMLInputElement>(null);
  const stopRef = useRef<boolean>(false);
  const apiKeysRef = useRef<ApiKeyInfo[]>([]);

  // Đồng bộ state và ref
  useEffect(() => {
    apiKeysRef.current = apiKeys;
    localStorage.setItem(LOCAL_STORAGE_KEYS, JSON.stringify(apiKeys));
  }, [apiKeys]);

  // Load keys from storage on mount
  useEffect(() => {
    const saved = localStorage.getItem(LOCAL_STORAGE_KEYS);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        // Reset cooldowns on load
        const cleaned = parsed.map((k: ApiKeyInfo) => ({ ...k, status: k.status === 'cooldown' ? 'active' : k.status }));
        setApiKeys(cleaned);
        apiKeysRef.current = cleaned;
      } catch (e) {
        console.error("Failed to load keys", e);
      }
    }
  }, []);

  // Check cooldowns every 2 seconds
  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now();
      let hasChange = false;
      const updatedKeys = apiKeysRef.current.map(k => {
        if (k.status === 'cooldown' && k.cooldownUntil && now >= k.cooldownUntil) {
          hasChange = true;
          return { ...k, status: 'active' as const, cooldownUntil: undefined };
        }
        return k;
      });

      if (hasChange) {
        setApiKeys(updatedKeys);
      }
    }, 2000);
    return () => clearInterval(interval);
  }, []);

  const addApiKey = () => {
    if (!newKeyInput.trim()) return;
    const newKey: ApiKeyInfo = {
      id: Math.random().toString(36).substr(2, 9),
      key: newKeyInput.trim(),
      status: 'active',
      useCount: 0
    };
    setApiKeys(prev => [...prev, newKey]);
    setNewKeyInput('');
    setIsWaitingForKeys(false);
  };

  const removeApiKey = (id: string) => {
    setApiKeys(prev => prev.filter(k => k.id !== id));
  };

  const markKeyCooldown = (id: string) => {
    setApiKeys(prev => prev.map(k => 
      k.id === id ? { 
        ...k, 
        status: 'cooldown' as const, 
        cooldownUntil: Date.now() + 60000 // Nghỉ 60 giây
      } : k
    ));
  };

  const markKeyExhausted = (id: string) => {
    setApiKeys(prev => prev.map(k => k.id === id ? { ...k, status: 'exhausted' as const } : k));
  };

  const incrementKeyCount = (id: string) => {
    setApiKeys(prev => prev.map(k => k.id === id ? { ...k, useCount: k.useCount + 1 } : k));
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0];
    if (selectedFile) {
      setFile(selectedFile);
      setSegments([]);
      setError(null);
      stopRef.current = false;
    }
  };

  const handleStop = () => {
    stopRef.current = true;
    setProcessing(prev => ({ ...prev, isAnalyzing: false, isSplitting: false }));
    setIsWaitingForKeys(false);
  };

  const getNextAvailableKey = () => {
    const activeKeys = apiKeysRef.current.filter(k => k.status === 'active');
    if (activeKeys.length === 0) return null;
    return activeKeys[Math.floor(Math.random() * activeKeys.length)];
  };

  const processAudio = async () => {
    if (!file) return;
    if (apiKeysRef.current.filter(k => k.status === 'active').length === 0) {
      setError("Cần ít nhất 1 Key 'Sẵn sàng'.");
      setShowKeyManager(true);
      return;
    }

    try {
      stopRef.current = false;
      setError(null);
      setProcessing(prev => ({ ...prev, isSplitting: true, progress: 0 }));
      const splitSegments = await splitAudio(file, 8);
      
      if (stopRef.current) {
        setProcessing(prev => ({ ...prev, isSplitting: false }));
        return;
      }

      setSegments(splitSegments);
      setProcessing(prev => ({ 
        ...prev, 
        isSplitting: false, 
        isAnalyzing: true, 
        totalSegments: splitSegments.length,
        completedSegments: 0 
      }));

      const queue = [...splitSegments.map((s, i) => ({ s, i }))];
      let completedCount = 0;
      // Giảm concurrency xuống 3 để tránh bị 429 quá nhanh
      const CONCURRENCY = 3;

      const runWorker = async () => {
        while (queue.length > 0 && !stopRef.current) {
          const item = queue.shift();
          if (!item) break;
          const { s, i } = item;
          let success = false;

          while (!success && !stopRef.current) {
            const currentApiKey = getNextAvailableKey();
            if (!currentApiKey) {
              setIsWaitingForKeys(true);
              await new Promise(resolve => setTimeout(resolve, 3000));
              continue; 
            }
            setIsWaitingForKeys(false);

            try {
              setSegments(prev => {
                const updated = [...prev];
                updated[i] = { ...updated[i], status: 'processing', usedKey: `***${currentApiKey.key.slice(-4)}` };
                return updated;
              });

              const timestampLabel = `${Math.floor(s.startTime)}s - ${Math.floor(s.endTime)}s`;
              const promptData = await analyzeSegment(currentApiKey.key, s.base64Data, i, timestampLabel, selectedStyle);

              if (stopRef.current) break;

              incrementKeyCount(currentApiKey.id);
              setSegments(prev => {
                const newSegments = [...prev];
                newSegments[i] = { ...newSegments[i], status: 'completed', promptData };
                return newSegments;
              });
              success = true;
              completedCount++;
              setProcessing(prev => ({ 
                ...prev, 
                completedSegments: completedCount,
                progress: (completedCount / splitSegments.length) * 100 
              }));
            } catch (err: any) {
              const msg = err.message || '';
              if (msg.includes('429')) {
                markKeyCooldown(currentApiKey.id);
                console.warn("Key bị giới hạn tốc độ, đang cho nghỉ 60s...");
                await new Promise(resolve => setTimeout(resolve, 1000));
              } else if (msg.includes('quota')) {
                markKeyExhausted(currentApiKey.id);
                console.warn("Key hết hạn mức ngày.");
              } else {
                console.error("Lỗi API:", err);
                await new Promise(resolve => setTimeout(resolve, 2000));
              }
            }
          }
        }
      };

      const workers = Array.from({ length: Math.min(CONCURRENCY, splitSegments.length) }, () => runWorker());
      await Promise.all(workers);
      setProcessing(prev => ({ ...prev, isAnalyzing: false }));
      setIsWaitingForKeys(false);
    } catch (err: any) {
      setError(err.message || 'Lỗi hệ thống');
      setProcessing(prev => ({ ...prev, isSplitting: false, isAnalyzing: false }));
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
  };

  const downloadJson = () => {
    const output = segments.filter(s => s.status === 'completed' && s.promptData).map(s => s.promptData);
    const blob = new Blob([JSON.stringify(output, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `prompt-${selectedStyle.id}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#0b0f1a] text-slate-200">
      <header className="border-b border-slate-800/60 bg-slate-900/40 backdrop-blur-xl sticky top-0 z-20 px-6 py-4">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-4">
            <div className="p-2.5 bg-gradient-to-br from-blue-600 to-indigo-600 rounded-xl shadow-lg shadow-blue-500/20">
              <SparklesIcon className="w-6 h-6 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-white tracking-tight uppercase">V-Prompt Studio</h1>
              <p className="text-[10px] font-medium text-slate-500 mt-1 uppercase tracking-widest">Smart Cooldown Engine</p>
            </div>
          </div>
          
          <div className="flex items-center gap-3">
            <button
              onClick={() => setShowKeyManager(!showKeyManager)}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold transition-all border ${
                showKeyManager ? 'bg-blue-600 border-blue-400 text-white' : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
              }`}
            >
              <KeyIcon className="w-5 h-5" />
              <span>Keys ({apiKeys.filter(k => k.status === 'active').length})</span>
            </button>
            {segments.some(s => s.status === 'completed') && (
              <button onClick={downloadJson} className="bg-slate-100 hover:bg-white text-slate-900 px-5 py-2 rounded-xl font-bold shadow-lg transition-all active:scale-95">
                <ArrowDownTrayIcon className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl mx-auto w-full p-6 space-y-8">
        {(processing.isAnalyzing || processing.isSplitting) && (
          <div className="bg-slate-900/60 border border-slate-800 rounded-2xl p-4 sticky top-24 z-10 backdrop-blur-md shadow-2xl">
            <div className="flex justify-between items-center mb-2">
              <span className="text-xs font-black uppercase tracking-widest text-blue-400 flex items-center gap-2">
                {isWaitingForKeys ? (
                  <><ClockIcon className="w-4 h-4 animate-pulse text-amber-500" /> <span className="text-amber-500">Đang chờ Key hết thời gian nghỉ...</span></>
                ) : (
                  <><ArrowPathIcon className="w-4 h-4 animate-spin" /> {processing.completedSegments}/{processing.totalSegments} đoạn</>
                )}
              </span>
              <span className="text-xs font-mono text-slate-500">{Math.round(processing.progress)}%</span>
            </div>
            <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
              <div 
                className={`h-full transition-all duration-500 ${isWaitingForKeys ? 'bg-amber-500 animate-pulse' : 'bg-blue-600 shadow-[0_0_10px_rgba(37,99,235,0.5)]'}`}
                style={{ width: `${processing.progress}%` }}
              ></div>
            </div>
          </div>
        )}

        {showKeyManager && (
          <div className="bg-slate-900/95 border border-blue-500/30 rounded-3xl p-6 shadow-2xl space-y-6">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold flex items-center gap-2 text-white">
                <ShieldCheckIcon className="w-6 h-6 text-blue-400" /> Quản lý Keys
              </h3>
              <p className="text-[10px] text-slate-500 uppercase tracking-tighter">Nếu lỗi 429 (Too many requests), key sẽ nghỉ 60s</p>
            </div>
            
            <div className="flex gap-3">
              <input type="password" value={newKeyInput} onChange={(e) => setNewKeyInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addApiKey()} placeholder="Dán API Key..." className="flex-1 bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-sm text-white focus:ring-2 focus:ring-blue-500/50" />
              <button onClick={addApiKey} className="bg-blue-600 hover:bg-blue-500 text-white px-6 py-3 rounded-xl font-bold flex items-center gap-2"><PlusIcon className="w-5 h-5" /> Thêm</button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {apiKeys.map(k => (
                <div key={k.id} className={`p-4 rounded-2xl border flex items-center justify-between transition-all ${
                  k.status === 'active' ? 'bg-slate-800/40 border-slate-700' : k.status === 'cooldown' ? 'bg-amber-900/10 border-amber-500/30' : 'bg-red-900/10 border-red-900/30'
                }`}>
                  <div className="flex items-center gap-3">
                    <div className={`p-2 rounded-lg ${k.status === 'active' ? 'bg-emerald-500/10 text-emerald-400' : k.status === 'cooldown' ? 'bg-amber-500/10 text-amber-500' : 'bg-red-500/10 text-red-400'}`}>
                      {k.status === 'active' ? <ShieldCheckIcon className="w-5 h-5" /> : k.status === 'cooldown' ? <ClockIcon className="w-5 h-5 animate-pulse" /> : <NoSymbolIcon className="w-5 h-5" />}
                    </div>
                    <div>
                      <p className="text-xs font-mono text-slate-300">****{k.key.slice(-6)}</p>
                      <p className="text-[9px] text-slate-500 uppercase font-black">
                        {k.status === 'active' ? 'Sẵn sàng' : k.status === 'cooldown' ? 'Đang nghỉ (60s)' : 'Hết hạn mức'} • {k.useCount} lượt
                      </p>
                    </div>
                  </div>
                  <button onClick={() => removeApiKey(k.id)} className="p-2 text-slate-500 hover:text-red-400"><TrashIcon className="w-5 h-5" /></button>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="bg-gradient-to-br from-slate-900 to-[#161b2a] border border-slate-800/80 rounded-3xl p-8 shadow-2xl space-y-8">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-8 items-start">
            <div className="space-y-4">
              <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-2"><SwatchIcon className="w-4 h-4" /> 1. Phong Cách</label>
              <div className="grid grid-cols-4 gap-2">
                {VIDEO_STYLES.map((style) => (
                  <button key={style.id} disabled={processing.isAnalyzing} onClick={() => setSelectedStyle(style)} className={`p-2.5 rounded-xl border flex flex-col items-center gap-1 transition-all ${selectedStyle.id === style.id ? 'bg-blue-600 border-blue-400 text-white' : 'bg-slate-800/40 border-slate-700 text-slate-400 hover:border-slate-500'}`}>
                    <span className="text-lg">{style.icon}</span>
                    <span className="text-[8px] font-black uppercase text-center leading-tight">{style.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-4">
              <label className="text-[10px] font-black text-slate-500 uppercase tracking-widest flex items-center gap-2"><CloudArrowUpIcon className="w-4 h-4" /> 2. Audio & Chạy</label>
              <div className="flex flex-col gap-3">
                <div onClick={() => !processing.isAnalyzing && fileInputRef.current?.click()} className={`flex items-center gap-4 border-2 border-dashed rounded-2xl px-5 py-4 cursor-pointer transition-all ${file ? 'border-blue-500 bg-blue-500/5' : 'border-slate-700 hover:border-slate-500 bg-slate-800/20'} ${processing.isAnalyzing ? 'opacity-50 cursor-not-allowed' : ''}`}>
                  <div className="p-2 bg-slate-800 rounded-lg text-blue-400"><CloudArrowUpIcon className="w-5 h-5" /></div>
                  <div className="flex-1 overflow-hidden">
                    <p className="font-bold text-xs text-white truncate">{file ? file.name : 'Chọn File...'}</p>
                  </div>
                  <input type="file" ref={fileInputRef} onChange={handleFileChange} accept="audio/*" className="hidden" />
                </div>
                <div className="flex gap-2">
                  <button disabled={!file || processing.isAnalyzing} onClick={processAudio} className={`flex-1 py-4 rounded-xl font-black text-xs transition-all flex items-center justify-center gap-2 ${!file || processing.isAnalyzing ? 'bg-slate-800 text-slate-600' : 'bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/20'}`}>
                    <BoltIcon className="w-4 h-4" /> CHẠY PHÂN TÍCH
                  </button>
                  {processing.isAnalyzing && <button onClick={handleStop} className="px-5 py-4 rounded-xl bg-red-600 text-white"><StopIcon className="w-5 h-5" /></button>}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {segments.map((s, idx) => (
            <div key={s.id} className={`bg-[#161b2a] border rounded-3xl p-6 transition-all ${s.status === 'completed' ? 'border-emerald-500/20' : s.status === 'processing' ? 'border-blue-500/50 ring-1 ring-blue-500/20' : 'border-slate-800'}`}>
              <div className="flex justify-between items-start mb-4">
                <div className="flex items-center gap-3">
                  <div className="w-7 h-7 rounded-lg bg-slate-800 flex items-center justify-center text-[10px] font-black text-blue-400 border border-slate-700">{idx + 1}</div>
                  <p className="text-[10px] font-mono text-slate-300">{Math.floor(s.startTime)}s - {Math.floor(s.endTime)}s</p>
                </div>
                {s.status === 'completed' && <button onClick={() => copyToClipboard(s.promptData?.visualPrompt || '')} className="p-1.5 text-slate-500 hover:text-white"><DocumentDuplicateIcon className="w-4 h-4" /></button>}
              </div>
              {s.promptData ? (
                <div className="space-y-4">
                  <p className="text-sm text-slate-200 leading-relaxed italic bg-slate-900/50 p-4 rounded-2xl border border-slate-800/40">"{s.promptData.visualPrompt}"</p>
                  <div className="grid grid-cols-2 gap-3 text-[9px] text-slate-500">
                    <div className="bg-slate-800/30 p-2 rounded-lg"><span className="font-black text-slate-600 block mb-0.5 uppercase">Camera:</span> {s.promptData.cameraMovement}</div>
                    <div className="bg-slate-800/30 p-2 rounded-lg"><span className="font-black text-slate-600 block mb-0.5 uppercase">Tech:</span> {s.promptData.technicalDetails}</div>
                  </div>
                </div>
              ) : s.status === 'processing' ? (
                <div className="py-10 flex flex-col items-center justify-center gap-3 opacity-60">
                  <SparklesIcon className="w-8 h-8 text-blue-500 animate-spin" />
                  <p className="text-[9px] font-black text-slate-500 uppercase tracking-widest">Đang nghe bằng {s.usedKey}</p>
                </div>
              ) : s.status === 'error' ? (
                <div className="py-10 flex flex-col items-center justify-center gap-2 text-center">
                  <ExclamationCircleIcon className="w-8 h-8 text-red-500" />
                  <p className="text-[9px] text-red-400 font-bold uppercase">{s.error || 'Cần thêm Key hoặc chờ nghỉ'}</p>
                </div>
              ) : (
                <div className="py-10 flex items-center justify-center opacity-5"><ClockIcon className="w-8 h-8" /></div>
              )}
            </div>
          ))}
          {segments.length === 0 && !processing.isSplitting && (
            <div className="col-span-full border-2 border-dashed border-slate-800/50 rounded-[3rem] py-24 flex flex-col items-center justify-center text-slate-600 bg-slate-900/10">
              <CloudArrowUpIcon className="w-12 h-12 mb-4 opacity-10" />
              <p className="text-xs font-black uppercase tracking-widest opacity-30">Chưa có dữ liệu phân tích</p>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
