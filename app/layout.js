import './globals.css';

export const metadata = {
  title: 'ELVO AI STUDIO',
  description: 'An AI-powered video generation studio using open-weight models and shared cloud GPU infrastructure.',
  applicationName: 'ELVO AI STUDIO'
};

export default function RootLayout({ children }) {
  return <html lang="en"><body>{children}</body></html>;
}
