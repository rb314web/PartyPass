import {render, screen} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {getDocFromServer} from 'firebase/firestore';
import PaymentReturn from './PaymentReturn';

vi.mock('../../config/firebase',()=>({}));
vi.mock('../../config/firestore',()=>({db:{}}));
vi.mock('firebase/firestore',()=>({getDocFromServer:vi.fn(),doc:vi.fn()}));

it('shows manual review immediately instead of polling a conflicting payment',async()=>{
  vi.mocked(getDocFromServer).mockResolvedValue({
    id:'order42',
    data:()=>({status:'pending',requiresReview:true,amount:'29.00',plan:'pro',createdAt:{toMillis:()=>Date.now()}}),
  } as unknown as Awaited<ReturnType<typeof getDocFromServer>>);
  render(<MemoryRouter initialEntries={['/payment/return?OrderID=order42']}><PaymentReturn/></MemoryRouter>);
  expect(await screen.findByRole('heading',{name:'Płatność wymaga weryfikacji'})).toBeVisible();
  expect(screen.getByText('order42')).toBeVisible();
  expect(screen.getByRole('link',{name:'Napisz do obsługi'})).toHaveAttribute('href',expect.stringContaining('order42'));
  expect(screen.getByRole('button',{name:'Kontynuuj'})).toBeEnabled();
  expect(getDocFromServer).toHaveBeenCalledTimes(1);
});

it('does not report a failed payment when its status cannot be read',async()=>{
  vi.spyOn(console,'error').mockImplementation(()=>{});
  vi.mocked(getDocFromServer).mockRejectedValue(Object.assign(new Error('denied'),{code:'permission-denied'}));
  render(<MemoryRouter initialEntries={['/payment/return?OrderID=order42']}><PaymentReturn/></MemoryRouter>);
  expect(await screen.findByText(/Zanim zapłacisz ponownie/)).toBeVisible();
  expect(screen.queryByText('Płatność nieudana')).toBeNull();
});
