import Hero from '@/components/home/Hero';
import FeaturePreview from '@/components/home/FeaturePreview';

export default function HomePage() {
  const scrollToPreview = () => {
    document.getElementById('preview')?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <>
      <Hero onExplore={scrollToPreview} />
      <FeaturePreview />
    </>
  );
}
