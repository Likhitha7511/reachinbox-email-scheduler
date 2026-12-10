import passport from 'passport';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import { prisma } from './db.js';
import { config } from './config.js';

passport.serializeUser((user:any, done) => done(null,user.id));
passport.deserializeUser(async (id:string,done) => {
  try { done(null,await prisma.user.findUnique({where:{id}})); } catch(e) { done(e); }
});
if (process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET) {
  passport.use(new GoogleStrategy({
    clientID:process.env.GOOGLE_CLIENT_ID,clientSecret:process.env.GOOGLE_CLIENT_SECRET,
    callbackURL:process.env.GOOGLE_CALLBACK_URL || `${config.apiUrl}/auth/google/callback`
  }, async (_at,_rt,profile,done) => {
    try {
      const email=profile.emails?.[0]?.value;
      if (!email) return done(new Error('Google account has no email'));
      const user=await prisma.user.upsert({
        where:{googleId:profile.id},
        update:{name:profile.displayName,email,avatar:profile.photos?.[0]?.value},
        create:{id:crypto.randomUUID(),googleId:profile.id,name:profile.displayName,email,avatar:profile.photos?.[0]?.value}
      });
      done(null,user);
    } catch(e) { done(e as Error); }
  }));
}
export default passport;
