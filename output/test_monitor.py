import sys
import os
sys.path.insert(0, r'C:\new_tdx_test\PYPlugins\user')
from tqcenter import tq

print('Initializing tq for monitor test...')
tq.initialize(__file__)
print('TQ initialized')

# Test getting stock list from sector
try:
    stocks = tq.get_stock_list_in_sector('3倍量20260511')
    print(f'Sector stocks: {len(stocks)}')
    if stocks:
        print(f'First 5: {stocks[:5]}')
        
        # Test getting market data
        test_stocks = stocks[:5]
        data = tq.get_market_data(
            field_list=['Close', 'Volume', 'High', 'Low', 'Open'],
            stock_list=test_stocks,
            period='1d',
            count=1
        )
        print('Market data retrieved for test stocks')
        
        # Check if we can calculate price change
        close_df = tq.price_df(data, 'Close', column_names=test_stocks)
        print(f'Close prices: {close_df.iloc[-1].to_dict()}')
    else:
        print('No stocks in sector, using default test stocks')
        test_stocks = ['000001.SZ', '600000.SH']
        data = tq.get_market_data(
            field_list=['Close', 'Volume'],
            stock_list=test_stocks,
            period='1d',
            count=2
        )
        close_df = tq.price_df(data, 'Close', column_names=test_stocks)
        print(f'Close prices: {close_df.iloc[-1].to_dict()}')
except Exception as e:
    print(f'Error: {e}')
    import traceback
    traceback.print_exc()

print('Monitor test completed')
