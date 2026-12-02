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
    expect(screen.getByText(/discord-native ai workflow/i)).toBeInTheDocument();
    expect(screen.getByText(/trust the pipeline, not the prompt/i)).toBeInTheDocument();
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
    expect(screen.getByText(/spec drafted & validated/i)).toBeInTheDocument();
    expect(screen.getByText(/40 rules tests pass/i)).toBeInTheDocument();
    expect(screen.getByText(/0 findings/i)).toBeInTheDocument();
    expect(screen.getByText(/review the checks and approve merge/i)).toBeInTheDocument();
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
    expect(screen.getByText('Automated Proof Before Merge')).toBeInTheDocument();
    expect(screen.getByText('Sovereign BYO-Cloud')).toBeInTheDocument();
  });

  it('claims nothing the pipeline does not enforce', () => {
    render(
      <MemoryRouter>
        <LandingPage />
      </MemoryRouter>
    );
    // "Agents never push straight to main" is backed by branch protection.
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
    expect(screen.getByText('Message Your Agent in Discord')).toBeInTheDocument();
    expect(screen.getByText(/Agents Build — The Pipeline Verifies/i)).toBeInTheDocument();
    expect(screen.getByText('Approve & Ship', { selector: 'h3' })).toBeInTheDocument();
  });
});
