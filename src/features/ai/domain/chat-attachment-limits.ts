export const maxChatImages = 5
export const maxChatImageBytes = 90_000
export const maxChatImageDimension = 512
export const maxChatAudioSeconds = 30
export const chatAudioSampleRate = 16_000
export const maxChatAudioBytes = 44 + maxChatAudioSeconds * chatAudioSampleRate * 2
// Base64 for a full recording and five images, plus the conversation JSON.
export const maxChatRequestBytes = 2_100_000
