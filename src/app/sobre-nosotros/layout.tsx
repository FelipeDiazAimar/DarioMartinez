import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Sobre nosotros · Darío Martínez Computación',
  description: 'Desde 1976 en computación y tecnología en San Francisco, Córdoba.',
  alternates: { canonical: '/sobre-nosotros' },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
