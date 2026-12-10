import nodemailer from 'nodemailer';
let transportPromise: Promise<nodemailer.Transporter> | undefined;
async function getTransport() {
  if (!transportPromise) transportPromise = (async () => {
    if (process.env.ETHEREAL_USER && process.env.ETHEREAL_PASS) {
      return nodemailer.createTransport({ host:'smtp.ethereal.email', port:587, secure:false, auth:{user:process.env.ETHEREAL_USER,pass:process.env.ETHEREAL_PASS} });
    }
    const test = await nodemailer.createTestAccount();
    console.log('Ethereal account:', test.user);
    return nodemailer.createTransport({ host:'smtp.ethereal.email', port:587, secure:false, auth:{user:test.user,pass:test.pass} });
  })();
  return transportPromise;
}
export async function sendMail(to:string, from:string, subject:string, body:string) {
  const transport = await getTransport();
  const info = await transport.sendMail({ from, to, subject, text:body });
  const previewUrl = nodemailer.getTestMessageUrl(info) || undefined;
  if (previewUrl) console.log('Ethereal preview:', previewUrl);
  return previewUrl;
}
