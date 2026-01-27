import { useState } from "react";
import { Send, Phone, Video, MoreVertical, Check, CheckCheck } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { mockConversations, Conversation, Message } from "@/lib/mockData";

function formatTime(date: Date): string {
  return date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
}

function formatDate(date: Date): string {
  const now = new Date();
  const diffDays = Math.floor((now.getTime() - date.getTime()) / 86400000);
  
  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export default function Messages() {
  const [selectedConversation, setSelectedConversation] = useState<Conversation | null>(
    mockConversations[0] || null
  );
  const [newMessage, setNewMessage] = useState('');
  const [messages, setMessages] = useState<Message[]>(
    mockConversations[0]?.messages || []
  );

  const handleSelectConversation = (conversation: Conversation) => {
    setSelectedConversation(conversation);
    setMessages(conversation.messages);
  };

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMessage.trim() || !selectedConversation) return;

    const message: Message = {
      id: `m${Date.now()}`,
      senderId: 'user',
      senderName: 'You',
      senderAvatar: '',
      content: newMessage,
      timestamp: new Date(),
      isOwn: true,
    };

    setMessages(prev => [...prev, message]);
    setNewMessage('');

    // Simulate reply after 1 second
    setTimeout(() => {
      const reply: Message = {
        id: `m${Date.now() + 1}`,
        senderId: selectedConversation.freelancerId,
        senderName: selectedConversation.freelancerName,
        senderAvatar: selectedConversation.freelancerAvatar,
        content: "Thanks for your message! I'll get back to you shortly.",
        timestamp: new Date(),
        isOwn: false,
      };
      setMessages(prev => [...prev, reply]);
    }, 1500);
  };

  return (
    <div className="flex h-[calc(100vh-3.5rem)]">
      {/* Conversations List */}
      <div className="w-80 border-r border-border flex flex-col">
        <div className="p-4 border-b border-border">
          <h2 className="font-semibold text-lg text-foreground">Messages</h2>
          <p className="text-sm text-muted-foreground">
            {mockConversations.length} conversations
          </p>
        </div>

        <ScrollArea className="flex-1">
          {mockConversations.map((conversation) => (
            <button
              key={conversation.id}
              onClick={() => handleSelectConversation(conversation)}
              className={`w-full p-4 flex items-start gap-3 border-b border-border hover:bg-secondary/50 transition-colors text-left ${
                selectedConversation?.id === conversation.id ? 'bg-secondary' : ''
              }`}
            >
              <div className="relative">
                <img
                  src={conversation.freelancerAvatar}
                  alt={conversation.freelancerName}
                  className="h-12 w-12 rounded-full bg-muted"
                />
                {conversation.unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 h-5 w-5 rounded-full bg-primary text-primary-foreground text-xs flex items-center justify-center font-bold">
                    {conversation.unreadCount}
                  </span>
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-medium text-foreground truncate">
                    {conversation.freelancerName}
                  </h3>
                  <span className="text-xs text-muted-foreground shrink-0">
                    {formatDate(conversation.lastMessageTime)}
                  </span>
                </div>
                <p className="text-xs text-muted-foreground truncate mt-0.5">
                  Re: {conversation.taskTitle}
                </p>
                <p className="text-sm text-muted-foreground truncate mt-1">
                  {conversation.lastMessage}
                </p>
              </div>
            </button>
          ))}
        </ScrollArea>
      </div>

      {/* Chat Area */}
      {selectedConversation ? (
        <div className="flex-1 flex flex-col">
          {/* Chat Header */}
          <div className="p-4 border-b border-border flex items-center justify-between">
            <div className="flex items-center gap-3">
              <img
                src={selectedConversation.freelancerAvatar}
                alt={selectedConversation.freelancerName}
                className="h-10 w-10 rounded-full bg-muted"
              />
              <div>
                <h3 className="font-medium text-foreground">
                  {selectedConversation.freelancerName}
                </h3>
                <p className="text-xs text-muted-foreground">
                  Re: {selectedConversation.taskTitle}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="icon">
                <Phone className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="icon">
                <Video className="h-4 w-4" />
              </Button>
              <Button variant="ghost" size="icon">
                <MoreVertical className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Messages */}
          <ScrollArea className="flex-1 p-4">
            <div className="space-y-4">
              {messages.map((message) => (
                <div
                  key={message.id}
                  className={`flex ${message.isOwn ? 'justify-end' : 'justify-start'}`}
                >
                  <div className={`flex items-end gap-2 max-w-[70%] ${message.isOwn ? 'flex-row-reverse' : ''}`}>
                    {!message.isOwn && (
                      <img
                        src={message.senderAvatar}
                        alt={message.senderName}
                        className="h-8 w-8 rounded-full bg-muted shrink-0"
                      />
                    )}
                    <div>
                      <div
                        className={`px-4 py-2 rounded-2xl ${
                          message.isOwn
                            ? 'bg-primary text-primary-foreground rounded-br-md'
                            : 'bg-secondary text-secondary-foreground rounded-bl-md'
                        }`}
                      >
                        <p className="text-sm">{message.content}</p>
                      </div>
                      <div className={`flex items-center gap-1 mt-1 ${message.isOwn ? 'justify-end' : ''}`}>
                        <span className="text-xs text-muted-foreground">
                          {formatTime(message.timestamp)}
                        </span>
                        {message.isOwn && (
                          <CheckCheck className="h-3 w-3 text-primary" />
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </ScrollArea>

          {/* Quick Actions */}
          <div className="px-4 py-2 border-t border-border">
            <div className="flex gap-2">
              <Button variant="outline" size="sm">Accept Offer</Button>
              <Button variant="outline" size="sm">Decline</Button>
              <Button variant="outline" size="sm">Counter-Offer</Button>
            </div>
          </div>

          {/* Message Input */}
          <form onSubmit={handleSendMessage} className="p-4 border-t border-border">
            <div className="flex gap-2">
              <Input
                placeholder="Type a message..."
                value={newMessage}
                onChange={(e) => setNewMessage(e.target.value)}
                className="bg-background border-border"
              />
              <Button type="submit" size="icon">
                <Send className="h-4 w-4" />
              </Button>
            </div>
          </form>
        </div>
      ) : (
        <div className="flex-1 flex items-center justify-center">
          <p className="text-muted-foreground">Select a conversation to start messaging</p>
        </div>
      )}
    </div>
  );
}
