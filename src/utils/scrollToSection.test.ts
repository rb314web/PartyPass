import { scrollToSectionWhenReady } from './scrollToSection';

const addSection = (id: string, skeleton = false) => {
  const el = document.createElement('section');
  el.id = id;
  if (skeleton) el.className = 'landing-section-skeleton';
  el.scrollIntoView = vi.fn();
  document.body.appendChild(el);
  return el;
};

const flushMutations = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('scrollToSectionWhenReady', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('scrolls immediately to a ready section (accepts "#id")', () => {
    const section = addSection('contact');

    const { found } = scrollToSectionWhenReady('#contact');

    expect(found).toBe(true);
    expect(section.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
  });

  it('waits for the real section to replace a skeleton, then scrolls again', async () => {
    const skeleton = addSection('contact', true);

    const { found, cancel } = scrollToSectionWhenReady('contact');
    expect(found).toBe(true);
    expect(skeleton.scrollIntoView).toHaveBeenCalledTimes(1);

    skeleton.remove();
    const real = addSection('contact');
    await flushMutations();

    expect(real.scrollIntoView).toHaveBeenCalledTimes(1);
    cancel();
  });

  it('reports not found when neither section nor skeleton exists', () => {
    const { found, cancel } = scrollToSectionWhenReady('contact');
    cancel();

    expect(found).toBe(false);
  });

  it('stops waiting after cancel', async () => {
    addSection('contact', true);
    const { cancel } = scrollToSectionWhenReady('contact');
    cancel();

    document.getElementById('contact')?.remove();
    const real = addSection('contact');
    await flushMutations();

    expect(real.scrollIntoView).not.toHaveBeenCalled();
  });
});
