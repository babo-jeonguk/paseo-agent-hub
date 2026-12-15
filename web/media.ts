/**
 * What a file path is, by its extension: one list for the chat (pictures, video links) and the files
 * panel. The server serves the same kinds (server/hostOps.ts MEDIA_MIME); a unit test keeps them equal.
 */
export const IMAGE_PATH = /\.(png|jpe?g|gif|webp|avif)$/i;
export const VIDEO_PATH = /\.(webm|mp4|m4v|mov)$/i;
export const AUDIO_PATH = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac)$/i;
export const PDF_PATH = /\.pdf$/i;
