// Copie para config.js e preencha com os dados do seu projeto Firebase
// (Console do Firebase > Configurações do projeto > Seus apps > App da Web).
self.VILMA360_CONFIG = {
  firebase: {
    apiKey: 'COLE_AQUI',
    authDomain: 'SEU-PROJETO.firebaseapp.com',
    projectId: 'SEU-PROJETO',
    storageBucket: 'SEU-PROJETO.firebasestorage.app',
    messagingSenderId: '000000000000',
    appId: '1:000000000000:web:0000000000000000',
  },
  region: 'southamerica-east1',
  // Cloud Messaging > Certificados push da Web > Par de chaves
  vapidKey: 'COLE_A_CHAVE_VAPID',
  // nome do bot criado no @BotFather, sem @ (deixe vazio para não usar Telegram)
  telegramBot: '',
  // endereço da função "saude", mostrado ao gerar a chave do app Android
  saudeUrl: 'https://southamerica-east1-SEU-PROJETO.cloudfunctions.net/saude',
};
