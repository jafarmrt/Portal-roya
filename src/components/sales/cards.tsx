import React from 'react';
import { ChartNoAxesColumn, Flag, Target } from 'lucide-react';
import { MEASURES, type SalesSummary } from '../../../shared/sales';
import { usePortal } from '../../context/PortalContext';
import { HomeCard, type HomeStatus } from '../dashboard/home/HomeCard';
import { cardUnits, LastMonthLine, Moments, MyTargetBody, UnitTargetBody, YearPathBody } from './bodies';
import { Freshness, SampleTag } from './parts';
import { useSales } from './salesStore';

// The three cards of «تارگت فروش» on the home page (src/homeCards.tsx).

const useStatus = (there: (sales: SalesSummary) => boolean): HomeStatus => {
  const { data, loaded } = useSales();
  return !loaded ? 'loading' : data && there(data) ? 'filled' : 'none';
};
export const useYearPathStatus = () => useStatus((s) => MEASURES.some((m) => s.company[m] && s.company[m].year.percent !== null));
export const useMyTargetStatus = () => useStatus((s) => s.mine !== null);
export const useUnitTargetStatus = () => useStatus((s) => cardUnits(s).length > 0);

const Frame: React.FC<{ icon: React.ReactNode; title: string; children: (sales: SalesSummary) => React.ReactNode }> = ({ icon, title, children }) => {
  const { setActiveTab } = usePortal();
  const { data } = useSales();
  if (!data) return null;
  return (
    <HomeCard icon={icon} title={title} mark={<SampleTag sales={data} />} action={{ label: 'جزئیات', onClick: () => setActiveTab('sales') }}>
      <div className="space-y-2.5">
        {children(data)}
        <Freshness sales={data} />
      </div>
    </HomeCard>
  );
};

/** «مسیر سال»: the company's year, for everyone. What was reached in the last days stands on it. */
export const YearPathCard: React.FC = () => (
  <Frame icon={<Flag />} title="مسیر سال">
    {(sales) => (
      <>
        <Moments sales={sales} max={1} />
        <LastMonthLine sales={sales} />
        <YearPathBody sales={sales} />
      </>
    )}
  </Frame>
);

/** «تارگت من»: only for someone with a target or sales of their own, and only their own. */
export const MyTargetCard: React.FC = () => (
  <Frame icon={<Target />} title="تارگت من">{(sales) => <MyTargetBody sales={sales} />}</Frame>
);

/** «تارگت واحد»: for the people of a sales unit and whoever runs it. */
export const UnitTargetCard: React.FC = () => (
  <Frame icon={<ChartNoAxesColumn />} title="تارگت واحد">{(sales) => <UnitTargetBody sales={sales} />}</Frame>
);
