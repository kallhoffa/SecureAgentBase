import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import LandingPage from '../posts';

const mockNavigate = vi.fn();

vi.mock('react-router', async () => {
  const actual = await vi.importActual('react-router');
  return {
    ...actual,
    useNavigate: () => mockNavigate,
  };
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe('LandingPage', () => {
  it('renders hero section with heading and two options', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );
    expect(screen.getByText('SecureAgentBase')).toBeInTheDocument();
    expect(screen.getAllByText(/Agents build/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/proves it/i)).toBeInTheDocument();
    expect(screen.getByText(/one-command bootstrap/i)).toBeInTheDocument();
    expect(screen.getByText(/web wizard/i)).toBeInTheDocument();
  });

  it('shows the guardrail pipeline in the dispatch mock', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );
    expect(screen.getByText(/@agent add stripe webhook handling/i)).toBeInTheDocument();
    expect(screen.getByText(/spec drafted/i)).toBeInTheDocument();
    expect(screen.getByText(/40 tests pass/i)).toBeInTheDocument();
    expect(screen.getByText(/0 findings/i)).toBeInTheDocument();
    expect(screen.getByText(/staging PR open, your call/i)).toBeInTheDocument();
  });

  it('navigates to infra-setup on wizard click', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByText(/launch setup wizard/i));
    expect(mockNavigate).toHaveBeenCalledWith('/infra-setup');
  });

  it('renders the three positioning pillars', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );
    expect(screen.getByText('Command From Discord')).toBeInTheDocument();
    expect(screen.getByText('Proof Before Merge')).toBeInTheDocument();
    expect(screen.getByText(/Your Cloud, Your Keys/i)).toBeInTheDocument();
  });

  it('claims nothing the pipeline does not enforce', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );
    expect(screen.getByText(/agents never push straight to main/i)).toBeInTheDocument();
  });

  it('links to the source repository', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );
    expect(screen.getByText(/view the source/i).closest('a')).toHaveAttribute(
      'href',
      'https://github.com/kallhoffa/SecureAgentBase'
    );
  });

  it('renders how it works section', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );
    expect(screen.getByText('How It Works')).toBeInTheDocument();
    expect(screen.getByText('Bootstrap the Pipeline')).toBeInTheDocument();
    expect(screen.getByText(/Message Your Agent/i)).toBeInTheDocument();
    expect(screen.getByText(/Agents Build, the Pipeline Verifies/i)).toBeInTheDocument();
    expect(screen.getByText(/Approve and Ship/i)).toBeInTheDocument();
  });

  it('uses the DESIGN.md graph paper identity (no cold gradients)', () => {
    const { container } = render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );
    const root = container.firstChild as HTMLElement;
    expect(root.className).toContain('graph-paper');
    expect(root.className).not.toContain('from-blue');
    expect(root.className).not.toContain('to-white');
  });
});
