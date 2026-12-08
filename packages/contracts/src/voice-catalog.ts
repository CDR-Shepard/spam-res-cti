/**
 * A phone voice the inbound agent (Alex) can use. `id` is the Voice picker's slug and its clip's file name
 * (/voices/<id>.mp3). `elevenLabsId` is the ElevenLabs library voice behind it.
 */
export interface CatalogVoice { id: string; name: string; style: string; elevenLabsId: string }

/**
 * ElevenLabs' 30 most-used American women's conversational voices (by characters spoken over a year, 2026-12-07),
 * in that order, then Siren, the voice the outbound caller used before.
 */
export const VOICE_CATALOG: readonly CatalogVoice[] = [
  { id: 'hope', name: 'Hope', style: 'Natural, Clear and Calm', elevenLabsId: 'OYTbf65OHHFELVut7v2H' },
  { id: 'hope-2', name: 'Hope', style: 'Bubbly, Gossipy and Girly', elevenLabsId: 'uYXf8XasLslADfZ2MB4u' },
  { id: 'jessica-anne-bogart', name: 'Jessica Anne Bogart', style: 'Chatty and Friendly', elevenLabsId: 'g6xIsTj2HwM6VR4iXFCw' },
  { id: 'jessica', name: 'Jessica', style: 'Playful, Bright, Warm', elevenLabsId: 'r1KmysJdVYZjJCm4mL3b' },
  { id: 'chrissy', name: 'Chrissy', style: 'Animated, Rapid and Inviting', elevenLabsId: '3eIAPRQVsX0VrSFmqoTf' },
  { id: 'ivanna', name: 'Ivanna', style: 'Young, Versatile and Casual', elevenLabsId: 'yM93hbw8Qtvdma2wCnJG' },
  { id: 'alexandra', name: 'Alexandra', style: 'Conversational and Natural', elevenLabsId: 'kdmDKE6EkgrWrrykO9Qt' },
  { id: 'dakota', name: 'Dakota', style: 'Engaging and Steady', elevenLabsId: 'P7x743VjyZEOihNNygQ9' },
  { id: 'sami-real', name: 'Sami Real', style: 'Confident and Conversational', elevenLabsId: 'O4cGUVdAocn0z4EpQ9yF' },
  { id: 'hope-3', name: 'Hope', style: 'Clear, Relatable and Charismatic', elevenLabsId: 'zGjIP4SZlMnY9m93k97r' },
  { id: 'heather-rey', name: 'Heather Rey', style: 'Rushed and Friendly', elevenLabsId: 'MnUw1cSnpiLoLhpd3Hqp' },
  { id: 'anya', name: 'Anya', style: '', elevenLabsId: 'd3MFdIuCfbAIwiu7jC4a' },
  { id: 'elise', name: 'Elise', style: 'Warm, Natural and Engaging', elevenLabsId: 'EST9Ui6982FZPSi7gCHi' },
  { id: 'eryn', name: 'Eryn', style: 'Friendly, Wholesome and Rich', elevenLabsId: 'dMyQqiVXTU80dDl2eNK8' },
  { id: 'lauren', name: 'Lauren', style: 'Friendly Customer Care Agent', elevenLabsId: '3liN8q8YoeB9Hk6AboKe' },
  { id: 'lauren-2', name: 'Lauren', style: 'Friendly, Comforting and Soft', elevenLabsId: 'DODLEQrClDo8wCz460ld' },
  { id: 'callie', name: 'Callie', style: 'Playful, Inviting and Friendly', elevenLabsId: '7YaUDeaStRuoYg3FKsmU' },
  { id: 'eryn-2', name: 'Eryn', style: 'Genuine, Friendly and Natural', elevenLabsId: 'kdnRe2koJdOK4Ovxn2DI' },
  { id: 'miranda', name: 'Miranda', style: 'Sweet, Bubbly and Feminine', elevenLabsId: 'PoHUWWWMHFrA8z7Q88pu' },
  { id: 'daisy-mae', name: 'Daisy Mae', style: 'Wise and Matter-of-Factly', elevenLabsId: 'S2fYVrVpl5QYHVJ1LkgT' },
  { id: 'liz', name: 'Liz', style: 'Educational and Expressive', elevenLabsId: 'wvk9Caj0nEx4l3I9LaR6' },
  { id: 'veda-sky', name: 'Veda Sky', style: 'Natural, Mindful and Caring', elevenLabsId: 'XcXEQzuLXRU9RcfWzEJt' },
  { id: 'christina', name: 'Christina', style: 'Natural and Conversational', elevenLabsId: 'X03mvPuTfprif8QBAVeJ' },
  { id: 'eve', name: 'Eve', style: 'Authentic, Energetic and Happy', elevenLabsId: 'BZgkqPqms7Kj9ulSkVzn' },
  { id: 'zuri', name: 'Zuri', style: 'Casual, Calm and Clear', elevenLabsId: 'C3x1TEM7scV4p2AXJyrp' },
  { id: 'ava', name: 'Ava', style: 'Eager, Helpful and Understanding', elevenLabsId: 'gJx1vCzNCD1EQHT212Ls' },
  { id: 'eryn-3', name: 'Eryn', style: 'Friendly, AI Assistant, Customer Service, American Female Voice', elevenLabsId: 'DXFkLCBUTmvXpp2QwZjA' },
  { id: 'angela', name: 'Angela', style: 'Conversational and Friendly', elevenLabsId: 'FUfBrNit0NNZAwb58KWH' },
  { id: 'lori', name: 'Lori', style: 'Happy, Sweet and Compassionate', elevenLabsId: 'TbMNBJ27fH2U0VgpSNko' },
  { id: 'annie-beth', name: 'Annie-Beth', style: 'Southern, Motherly and Kind', elevenLabsId: 'c4TutCiAuWP4vwb1xebb' },
  { id: 'siren', name: 'Siren', style: 'Natural, Realistic and Conversational', elevenLabsId: 'eXpIbVcVbLo8ZJQDlDnl' },
];

/** Several voices share a first name, so a voice is named with its style. */
export const catalogVoiceLabel = (voice: CatalogVoice): string => (voice.style ? `${voice.name} (${voice.style})` : voice.name);

export const catalogVoice = (id: string): CatalogVoice | undefined => VOICE_CATALOG.find((v) => v.id === id);
