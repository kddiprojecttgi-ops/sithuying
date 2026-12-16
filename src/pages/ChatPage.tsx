import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, CheckCheck, Image as ImageIcon, Reply, Send, Smile, Sticker, Trash2, X } from 'lucide-react';
import { LOVE_STICKERS, StickerIllustration } from '../components/Stickers';
import { useLanguage } from '../context/LanguageContext';
import { useUniverse } from '../context/UniverseContext';
import { formatTemplate, formatTimeLocalized } from '../i18n';
import { api } from '../lib/api';
import type { ChatMessage } from '../types/app';

const QUICK_EMOJIS = ['❤️', '🥰', '😂', '🥺', '✨', '🫂'];

export function ChatPage() {
  const { user, partner, partnerOnline, partnerTyping, sendTyping, syncVersion, pushToast } = useUniverse();
  const { language, t } = useLanguage();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [showStickers, setShowStickers] = useState(false);
  const [activeReactionMsgId, setActiveReactionMsgId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const typingTimeoutRef = useRef<number | null>(null);

  const loadMessages = useCallback(async () => {
    try {
      const data = await api.getMessages();
      setMessages(data);
      const hasUnreadFromPartner = data.some(
        (m) => m.sender_id !== user?.id && !m.reads.some((r) => r.user_id === user?.id)
      );
      if (hasUnreadFromPartner) {
        await api.markMessagesRead();
      }
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.chat.loadError, tone: 'error' });
    } finally {
      setLoading(false);
    }
  }, [pushToast, t.chat.loadError, user?.id]);

  useEffect(() => {
    void loadMessages();
  }, [loadMessages, syncVersion.messages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, partnerTyping]);

  const handleTextChange = (val: string) => {
    setText(val);
    sendTyping(val.trim().length > 0);
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => {
      sendTyping(false);
    }, 2000);
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    sendTyping(false);
    try {
      const created = await api.sendMessage({
        message_type: 'text',
        content: trimmed,
        reply_to_id: replyTo?.id || null,
      });
      setMessages((prev) => (prev.some((m) => m.id === created.id) ? prev : [...prev, created]));
      setText('');
      setReplyTo(null);
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.chat.sendError, tone: 'error' });
    } finally {
      setSending(false);
    }
  };

  const handleSendSticker = async (stickerId: string) => {
    setShowStickers(false);
    try {
      const created = await api.sendMessage({
        message_type: 'sticker',
        content: '',
        sticker_id: stickerId,
        reply_to_id: replyTo?.id || null,
      });
      setMessages((prev) => (prev.some((m) => m.id === created.id) ? prev : [...prev, created]));
      setReplyTo(null);
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.chat.stickerError, tone: 'error' });
    }
  };

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadingPhoto(true);
    try {
      const uploaded = await api.uploadMedia(file);
      const created = await api.sendMessage({
        message_type: 'photo',
        content: text.trim(),
        media_path: uploaded.storage_path,
        reply_to_id: replyTo?.id || null,
      });
      setMessages((prev) => (prev.some((m) => m.id === created.id) ? prev : [...prev, created]));
      setText('');
      setReplyTo(null);
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.chat.uploadError, tone: 'error' });
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleToggleReaction = async (messageId: string, emoji: string) => {
    setActiveReactionMsgId(null);
    try {
      await api.toggleReaction(messageId, emoji);
      await loadMessages();
    } catch {
      // silent
    }
  };

  const handleDeleteMessage = async (messageId: string) => {
    try {
      await api.deleteMessage(messageId);
      setMessages((prev) => prev.filter((m) => m.id !== messageId));
    } catch (err) {
      pushToast({ title: err instanceof Error ? err.message : t.chat.deleteError, tone: 'error' });
    }
  };

  const partnerName =
    partner?.nickname || partner?.profile?.nickname || partner?.profile?.display_name || t.common.yourPartner;

  return (
    <div className="flex flex-col h-[calc(100dvh-10rem-env(safe-area-inset-top,0px)-env(safe-area-inset-bottom,0px))] lg:h-[calc(100dvh-5rem)] rounded-3xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] overflow-hidden">
      {/* Chat Header */}
      <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          {partner?.profile?.avatar_url && (
            <img
              src={partner.profile.avatar_url}
              alt={partnerName}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-full object-cover border border-[var(--border-hairline)]"
            />
          )}
          <div className="min-w-0">
            <h1 className="font-display text-2xl font-semibold truncate">
              {partner ? partnerName : t.nav.privateChat}
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              {partnerTyping
                ? formatTemplate(t.chat.typingStatus, { name: partnerName })
                : partnerOnline
                  ? t.shell.onlineNow
                  : t.chat.privateRoomSubtitle}
            </p>
          </div>
        </div>
      </div>

      {/* Messages Feed */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4 bg-[var(--bg-canvas)]">
        {loading ? (
          <p className="text-sm text-[var(--text-secondary)] text-center py-10">{t.chat.loadingMessages}</p>
        ) : messages.length === 0 ? (
          <div className="text-center py-16 max-w-sm mx-auto">
            <p className="font-display text-2xl font-semibold">{t.chat.emptyTitle}</p>
            <p className="text-sm text-[var(--text-secondary)] mt-1 leading-relaxed">{t.chat.emptySub}</p>
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = msg.sender_id === user?.id;
            const quoted = msg.reply_to_id ? messages.find((m) => m.id === msg.reply_to_id) : null;
            const isReadByPartner = isMine && msg.reads.some((r) => r.user_id !== user?.id);

            const reactionGroups = msg.reactions.reduce<Record<string, { count: number; mine: boolean }>>(
              (acc, r) => {
                if (!acc[r.emoji]) acc[r.emoji] = { count: 0, mine: false };
                acc[r.emoji].count += 1;
                if (r.user_id === user?.id) acc[r.emoji].mine = true;
                return acc;
              },
              {}
            );

            return (
              <div key={msg.id} className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                <div className={`group max-w-[82%] sm:max-w-[68%] flex flex-col ${isMine ? 'items-end' : 'items-start'}`}>
                  {quoted && (
                    <div className="mb-1 px-3 py-1.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-xs text-[var(--text-secondary)] max-w-full truncate">
                      {t.chat.replyingTo}{' '}
                      {quoted.message_type === 'photo'
                        ? t.chat.photoLabel
                        : quoted.message_type === 'sticker'
                          ? t.chat.stickerLabel
                          : quoted.content}
                    </div>
                  )}

                  {msg.message_type === 'sticker' && msg.sticker_id ? (
                    <div className="relative">
                      <StickerIllustration stickerId={msg.sticker_id} size={74} />
                    </div>
                  ) : (
                    <div
                      className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                        isMine
                          ? 'bg-[var(--accent-primary)] text-[var(--accent-ink)]'
                          : 'bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-primary)]'
                      }`}
                    >
                      {msg.message_type === 'photo' && msg.media_url && (
                        <img
                          src={msg.media_url}
                          alt={t.chat.sharedPhotoAlt}
                          referrerPolicy="no-referrer"
                          className="rounded-xl max-h-72 w-auto object-cover mb-2"
                        />
                      )}
                      {msg.content && <p className="whitespace-pre-wrap break-words">{msg.content}</p>}
                    </div>
                  )}

                  {/* Reactions */}
                  {Object.keys(reactionGroups).length > 0 && (
                    <div className="flex flex-wrap gap-1 mt-1">
                      {Object.entries(reactionGroups).map(([emoji, info]) => (
                        <button
                          key={emoji}
                          onClick={() => handleToggleReaction(msg.id, emoji)}
                          className={`px-2 py-0.5 rounded-lg text-xs border transition-colors ${
                            info.mine
                              ? 'bg-[var(--accent-soft)] border-[var(--accent-primary)]'
                              : 'bg-[var(--bg-surface)] border-[var(--border-hairline)]'
                          }`}
                        >
                          {emoji} {info.count > 1 ? info.count : ''}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Timestamp, Read Receipt & Actions */}
                  <div className="flex items-center gap-2 mt-1 text-[11px] text-[var(--text-muted)]">
                    <span className="tabular-nums">{formatTimeLocalized(msg.created_at, language)}</span>
                    {isMine && (
                      <span className="inline-flex items-center gap-0.5">
                        {isReadByPartner ? (
                          <>
                            <CheckCheck className="w-3.5 h-3.5 text-[var(--accent-primary)]" />
                            <span>{t.chat.readReceipt}</span>
                          </>
                        ) : (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>{t.chat.sentReceipt}</span>
                          </>
                        )}
                      </span>
                    )}

                    <button
                      onClick={() => setReplyTo(msg)}
                      className="opacity-70 hover:opacity-100 p-1"
                      aria-label={t.chat.replyAria}
                    >
                      <Reply className="w-3.5 h-3.5" />
                    </button>
                    <button
                      onClick={() => setActiveReactionMsgId(activeReactionMsgId === msg.id ? null : msg.id)}
                      className="opacity-70 hover:opacity-100 p-1"
                      aria-label={t.chat.reactAria}
                    >
                      <Smile className="w-3.5 h-3.5" />
                    </button>
                    {isMine && (
                      <button
                        onClick={() => handleDeleteMessage(msg.id)}
                        className="opacity-70 hover:opacity-100 p-1 hover:text-rose-500"
                        aria-label={t.chat.deleteAria}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {activeReactionMsgId === msg.id && (
                    <div className="mt-1 flex items-center gap-1 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-1 shadow-sm">
                      {QUICK_EMOJIS.map((em) => (
                        <button
                          key={em}
                          onClick={() => handleToggleReaction(msg.id, em)}
                          className="p-1.5 text-base hover:scale-110 transition-transform"
                        >
                          {em}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {partnerTyping && (
          <div className="text-xs text-[var(--text-secondary)] italic">
            {formatTemplate(t.chat.writingIndicator, { name: partnerName })}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* Sticker Picker Drawer */}
      {showStickers && (
        <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">{t.chat.loveStickers}</span>
            <button onClick={() => setShowStickers(false)} className="text-xs text-[var(--text-muted)]">
              {t.common.close}
            </button>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-1">
            {LOVE_STICKERS.map((s) => (
              <button
                key={s.id}
                onClick={() => handleSendSticker(s.id)}
                className="shrink-0 hover:scale-[1.03] transition-transform"
              >
                <StickerIllustration stickerId={s.id} size={54} />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Reply Preview */}
      {replyTo && (
        <div className="px-4 py-2 border-t border-[var(--border-hairline)] bg-[var(--bg-subtle)] flex items-center justify-between gap-3 text-xs">
          <span className="truncate text-[var(--text-secondary)]">
            {t.chat.replyingTo}{' '}
            {replyTo.content || (replyTo.message_type === 'photo' ? t.chat.photoLabel : t.chat.stickerLabel)}
          </span>
          <button onClick={() => setReplyTo(null)} aria-label={t.chat.cancelReplyAria}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Composer */}
      <form onSubmit={handleSendText} className="p-3 sm:p-4 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] flex items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp,image/gif"
          onChange={handlePhotoSelect}
          className="hidden"
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploadingPhoto}
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] shrink-0"
          aria-label={t.chat.sendPhotoAria}
        >
          <ImageIcon className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={() => setShowStickers((v) => !v)}
          className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl border border-[var(--border-hairline)] hover:bg-[var(--bg-subtle)] text-[var(--text-secondary)] shrink-0"
          aria-label={t.chat.openStickersAria}
        >
          <Sticker className="w-5 h-5" />
        </button>

        <input
          type="text"
          value={text}
          onChange={(e) => handleTextChange(e.target.value)}
          placeholder={uploadingPhoto ? t.chat.uploadingPhoto : t.chat.messagePlaceholder}
          className="flex-1 min-w-0 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--ring-focus)] min-h-[44px]"
        />

        <button
          type="submit"
          disabled={!text.trim() || sending}
          className="min-w-[44px] min-h-[44px] px-4 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-ink)] flex items-center justify-center gap-1.5 text-sm font-semibold transition-colors disabled:opacity-50 shrink-0"
          aria-label={t.chat.sendAria}
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">{t.chat.sendBtn}</span>
        </button>
      </form>
    </div>
  );
}
