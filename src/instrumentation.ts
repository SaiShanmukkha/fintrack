export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startInAppScheduler } = await import('@/features/finance/scheduler');
    startInAppScheduler();
  }
}
