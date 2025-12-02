// Check Learning System Status
import db from './src/database/connection.js';

async function checkLearningStatus() {
  console.log('\n🧠 === LEARNING SYSTEM STATUS CHECK ===\n');
  
  try {
    // Check what tables exist
    const tablesResult = await db.query(`
      SELECT table_name FROM information_schema.tables 
      WHERE table_schema = 'public' ORDER BY table_name
    `);
    console.log('📋 Database Tables:');
    tablesResult.rows.forEach(row => console.log('   -', row.table_name));
    console.log('');
    
    // Check alert_outcomes table
    try {
      const outcomesCount = await db.query('SELECT COUNT(*) as total FROM alert_outcomes');
      const completedCount = await db.query('SELECT COUNT(*) as completed FROM alert_outcomes WHERE completed = 1');
      const winnersCount = await db.query('SELECT COUNT(*) as winners FROM alert_outcomes WHERE was_winner = 1');
      const rugsCount = await db.query('SELECT COUNT(*) as rugs FROM alert_outcomes WHERE was_rug = 1');
      
      console.log('📊 Alert Outcomes Table:');
      console.log('   Total tracked:', outcomesCount.rows[0].total);
      console.log('   Completed:', completedCount.rows[0].completed);
      console.log('   Winners:', winnersCount.rows[0].winners);
      console.log('   Rugs:', rugsCount.rows[0].rugs);
      console.log('');
      
      // Get recent outcomes
      const recentOutcomes = await db.query(`
        SELECT token_name, signals, max_gain, max_loss, was_winner, was_rug, completed, alerted_at
        FROM alert_outcomes 
        ORDER BY alerted_at DESC 
        LIMIT 5
      `);
      
      if (recentOutcomes.rows.length > 0) {
        console.log('📈 Recent Outcomes:');
        recentOutcomes.rows.forEach(row => {
          const status = row.completed ? (row.was_winner ? '✅ Winner' : (row.was_rug ? '💀 Rug' : '❌ Loser')) : '⏳ Tracking';
          const alertTime = new Date(parseInt(row.alerted_at)).toLocaleString();
          console.log(`   ${row.token_name}: ${status} (${alertTime})`);
          if (row.completed) {
            console.log(`      Max Gain: ${row.max_gain?.toFixed(1) || 0}% | Max Loss: ${row.max_loss?.toFixed(1) || 0}%`);
          }
        });
        console.log('');
      }
    } catch (e) {
      console.log('❌ alert_outcomes table error:', e.message);
      console.log('   Table may not exist or has wrong schema\n');
    }
    
    // Check weight_adjustments table
    try {
      const adjustmentsCount = await db.query('SELECT COUNT(*) as total FROM weight_adjustments');
      console.log('⚖️ Weight Adjustments Table:');
      console.log('   Total adjustments:', adjustmentsCount.rows[0].total);
      
      const recentAdjustments = await db.query(`
        SELECT timestamp, adjustments FROM weight_adjustments 
        ORDER BY timestamp DESC LIMIT 3
      `);
      
      if (recentAdjustments.rows.length > 0) {
        console.log('   Recent adjustments:');
        recentAdjustments.rows.forEach(row => {
          const adj = JSON.parse(row.adjustments || '{}');
          const adjCount = Object.keys(adj).length;
          console.log(`      ${new Date(row.timestamp).toLocaleString()}: ${adjCount} signal(s) adjusted`);
        });
      }
      console.log('');
    } catch (e) {
      console.log('❌ weight_adjustments table error:', e.message);
      console.log('   Table may not exist\n');
    }
    
    // Check trades table (for tradeOutcomeTracker)
    try {
      const tradesCount = await db.query('SELECT COUNT(*) as total FROM trades');
      const completedTrades = await db.query(`SELECT COUNT(*) as completed FROM trades WHERE outcome != 'active'`);
      
      console.log('💰 Trades Table:');
      console.log('   Total trades:', tradesCount.rows[0].total);
      console.log('   Completed trades:', completedTrades.rows[0].completed);
      console.log('');
    } catch (e) {
      console.log('❌ trades table error:', e.message);
      console.log('   Table may not exist\n');
    }
    
    // Check training_feedback table
    try {
      const feedbackCount = await db.query('SELECT COUNT(*) as total FROM training_feedback');
      console.log('🎓 Training Feedback Table:');
      console.log('   Total feedback entries:', feedbackCount.rows[0].total);
      console.log('');
    } catch (e) {
      console.log('❌ training_feedback table error:', e.message);
      console.log('');
    }
    
  } catch (error) {
    console.log('❌ Database connection error:', error.message);
  }
  
  console.log('=====================================\n');
  process.exit(0);
}

checkLearningStatus();
