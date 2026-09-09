#include "DIY_Remote/DIY_Remote.h"
#include "usart.h"
#include "Bsp_DBUS/uart_bsp.h"
#include "Protocol/protocol.h"
#include "RS485/RS485.h"

static int parse_remote_data(uint8_t* rx_data, VTM_RemoteData* remote_data);
static int SBUS_TO_mt6816(uint8_t* rx_data, DIY_Rommte_StructDef* remote_data);
void USART_IT_mt6816Data(void);
void USART_IT_RemoteData(void);
__attribute__((section(".ram_d1"))) uint8_t DIY_Remote_Data[2][64];
uint8_t DIY_Remote_Status = 0;
uint8_t Data_Rxlans = 0;
uint8_t Data_RXflag = 0;
VTM_RemoteData vtm_CTRL;
DIY_Rommte_StructDef mapping_joints;

void Remote_Ctrl_Init()
{
	HAL_UART_Receive_DMA(&huart1, DIY_Remote_Data[0], 1); 
	__HAL_LINKDMA(&huart1, hdmarx, hdma_usart1_rx);
	__HAL_UART_ENABLE_IT(&huart1, UART_IT_IDLE);
}

//void HAL_UART_RxCpltCallback(UART_HandleTypeDef *huart)
//{
//	if(huart == &huart10)
//	{
//		if(Data_RXflag != 0){
//			if(Data_Rxlans == 0xA5||DIY_Remote_Data[DIY_Remote_Status][0] == 0xA5){
//				DIY_Remote_Data[DIY_Remote_Status][0] = 0xA5;
//				USART_IT_mt6816Data();}
//			else if(Data_Rxlans != 0xA9||DIY_Remote_Data[DIY_Remote_Status][0] == 0xA9){
//				DIY_Remote_Data[DIY_Remote_Status][0] = 0xA9;
//				USART_IT_RemoteData();}
//		}
//		else{
//			if(Data_Rxlans == 0xA5||Data_Rxlans == 0xA9)
//				Data_RXflag = 1;
// HAL_UART_Receive_IT(&huart10, &Data_Rxlans, 1); //
//		}
//	}
//}

void Remote_CtrlCallback()	
{
	
	if(DIY_Remote_Data[DIY_Remote_Status][0] == 0xA9 && DIY_Remote_Data[DIY_Remote_Status][1] == 0x53)
	{
		parse_remote_data(DIY_Remote_Data[DIY_Remote_Status], &vtm_CTRL);
		RS485_1_Send();
	}
	
	else if(DIY_Remote_Data[DIY_Remote_Status][0] == 0xA5)
	{
		
		SBUS_TO_mt6816(DIY_Remote_Data[DIY_Remote_Status], &mapping_joints);
	}
	
	DIY_Remote_Status = !DIY_Remote_Status;
	
	
	
	HAL_UART_Receive_DMA(&huart1, DIY_Remote_Data[DIY_Remote_Status], 40);

}

static int parse_remote_data(uint8_t* rx_data, VTM_RemoteData* remote_data) {
    
    if (rx_data[0] != 0xA9 || rx_data[1] != 0x53) {
        return -1; // ֡ͷ
    }
	Last_Button_Flag = rc_ctrl.key.v;
	remote_data->header1 = rx_data[0];
	remote_data->header2 = rx_data[1];
    
    // ͨ
    remote_data->right_stick_h = (rx_data[2] | (uint16_t)rx_data[3] << 8) & 0x7FF;
    
    // ͨ
    remote_data->right_stick_v = ((rx_data[3] >> 3) | (rx_data[4] << 5)) & 0x7FF;
    
    // ͨ
    remote_data->left_stick_v = ((rx_data[4] >> 6) | (rx_data[5] << 2) | (rx_data[6] << 10)) & 0x7FF;
    
    // ͨ
    remote_data->left_stick_h = ((rx_data[6] >> 1) | (rx_data[7] << 7)) & 0x7FF;
    
    
    remote_data->mode_switch = (rx_data[7] >> 4) & 0x0003;      // λ60-61
    remote_data->pause_button = (rx_data[7] >> 6) & 0x0001;     // λ62
    remote_data->custom_btn_left = (rx_data[7]>> 7) & 0x0001;         // λ63
    remote_data->custom_btn_right = rx_data[8] & 0x0001; // λ64
    
    
    remote_data->dial = ((rx_data[8] >> 1) | (rx_data[9] << 7)) & 0x7FF;
    
    
    remote_data->trigger = (rx_data[9] >> 4) & 0x01;
    
    
    remote_data->mouse_x = (int16_t)(rx_data[10] | (rx_data[11] << 8))&0xFFFF;  // λ80-95
    remote_data->mouse_y = (int16_t)(rx_data[12] | (rx_data[13] << 8))&0xFFFF;  // λ96-111
    remote_data->mouse_z = (int16_t)(rx_data[14] | (rx_data[15] << 8))&0xFFFF;
    
    
    remote_data->mouse_left = rx_data[16] & 0x03;    // λ128-129
    remote_data->mouse_right = (rx_data[16] >> 2) & 0x03;   // λ130-131
    remote_data->mouse_middle = (rx_data[16] >> 4) & 0x03;  // λ132-133
    
    
    remote_data->keyboard = (rx_data[17] | (rx_data[18] << 8)) & 0xFFFF;  // λ136-151
    
    // CRCУ
    remote_data->crc = (rx_data[20] | (rx_data[21] << 8)) & 0xFFFF;  // λ152-167
	
	remote_data->right_stick_h  -= RC_CH_VALUE_OFFSET;
	remote_data->right_stick_v  -= RC_CH_VALUE_OFFSET;
	remote_data->left_stick_v  -= RC_CH_VALUE_OFFSET;
	remote_data->left_stick_h  -= RC_CH_VALUE_OFFSET;
    remote_data->dial -= RC_CH_VALUE_OFFSET;
	if(is_NewRemote)
	{
		rc_ctrl.rc.ch[0] = remote_data->right_stick_h;
		rc_ctrl.rc.ch[1] = remote_data->right_stick_v;
		rc_ctrl.rc.ch[2] = remote_data->left_stick_h;
		rc_ctrl.rc.ch[3] = remote_data->left_stick_v;
		rc_ctrl.rc.ch[4] = remote_data->dial;
		if(remote_data->mode_switch == 2){
			rc_ctrl.rc.s[0] = 1;
			rc_ctrl.rc.s[1] = 3;
		}else if(remote_data->mode_switch == 1){
			rc_ctrl.rc.s[0] = 1;
			rc_ctrl.rc.s[1] = 2;
		}else{
			rc_ctrl.rc.s[0] = 2;
			rc_ctrl.rc.s[1] = 2;
		}
		rc_ctrl.key.v  = remote_data->keyboard;
		rc_ctrl.mouse.x = remote_data->mouse_x;
		rc_ctrl.mouse.y = remote_data->mouse_y;
		rc_ctrl.mouse.z = remote_data->mouse_z;
		rc_ctrl.mouse.press_l = remote_data->mouse_left;
		rc_ctrl.mouse.press_r = remote_data->mouse_right;
	}
		RC_MODE_CONTROL();
		Key_Counter_Update();
		Mouse_Update();

    return 0;
   
}

void USART_IT_RemoteData()
{
	if(Data_Rxlans == 0xA9&&Data_RXflag == 0)
	{
		DIY_Remote_Data[DIY_Remote_Status][0] = Data_Rxlans;
		Data_RXflag = 1;//֡ͷ0xA9
	}
	else if(Data_Rxlans == 0x53&&Data_RXflag == 1)
	{
		DIY_Remote_Data[DIY_Remote_Status][1] = Data_Rxlans;
		HAL_UART_Receive_DMA(&huart10, &DIY_Remote_Data[DIY_Remote_Status][2], 20);
		Data_RXflag = 2;//֡ͷ0x53
	}
	else if(Data_RXflag == 2)
	{
		Data_RXflag = 0;//֡ͷ0x53
		parse_remote_data(DIY_Remote_Data[DIY_Remote_Status], &vtm_CTRL);
	}
	else{
		HAL_UART_Receive_IT(&huart10, &Data_Rxlans, 1);
		Data_RXflag = 0;
	}
	if(Data_RXflag != 2)
	{
		HAL_UART_Receive_IT(&huart10, &Data_Rxlans, 1);
	}
}
//uint8_t CRC8;
//void USART_IT_mt6816Data()
//{
//	if(Data_Rxlans == 0xA5&&Data_RXflag == 0)
//	{
//		DIY_Remote_Data[DIY_Remote_Status][0] = Data_Rxlans;
//		Data_RXflag = 1;//֡ͷ0xA5
//	}
//	else if(Data_Rxlans == 0x1E&&Data_RXflag == 1)
//	{
//		DIY_Remote_Data[DIY_Remote_Status][1] = Data_Rxlans;
//		Data_RXflag = 2;//֡ͷ0x1E
//	}
//	else if(Data_Rxlans == 0x00&&Data_RXflag == 2)
//	{
//		DIY_Remote_Data[DIY_Remote_Status][2] = Data_Rxlans;
// Data_RXflag = 3;//
//	}
//	else if(Data_RXflag == 3)
//	{
//		DIY_Remote_Data[DIY_Remote_Status][3] = Data_Rxlans;
// Data_RXflag = 4;//
//	}
// else if(((CRC8 =get_crc8_check_sum(DIY_Remote_Data[DIY_Remote_Status], 4, 0xff)) == Data_Rxlans)&&Data_RXflag == 4) // У
//	{
//		DIY_Remote_Data[DIY_Remote_Status][4] = Data_Rxlans;
//		HAL_UART_Receive_DMA(&huart10, &DIY_Remote_Data[DIY_Remote_Status][5], 2);
// Data_RXflag = 5;//crc8У
//	}
//	else if(((DIY_Remote_Data[DIY_Remote_Status][6]<<8|DIY_Remote_Data[DIY_Remote_Status][5]) == 0x0302)&&Data_RXflag == 5)
//	{
//		HAL_UART_Receive_DMA(&huart10, &DIY_Remote_Data[DIY_Remote_Status][7], 32);
// Data_RXflag = 6;//crc8У
//	}
//	else if(((DIY_Remote_Data[DIY_Remote_Status][37] |(uint16_t)DIY_Remote_Data[DIY_Remote_Status][38]<<8)== get_crc16_check_sum(DIY_Remote_Data[DIY_Remote_Status], 37, 0xffff))&&Data_RXflag == 6)
//	{
// // У
//		mapping_joints.mt6816[0].data[0].s[0] = DIY_Remote_Data[DIY_Remote_Status][7];
//		mapping_joints.mt6816[0].data[0].s[1] = DIY_Remote_Data[DIY_Remote_Status][8];
//		mapping_joints.mt6816[0].data[0].s[2] = DIY_Remote_Data[DIY_Remote_Status][9];
//		mapping_joints.mt6816[0].data[0].s[3] = DIY_Remote_Data[DIY_Remote_Status][10];
//		mapping_joints.mt6816[1].data[0].s[0] = DIY_Remote_Data[DIY_Remote_Status][11];
//		mapping_joints.mt6816[1].data[0].s[1] = DIY_Remote_Data[DIY_Remote_Status][12];
//		mapping_joints.mt6816[1].data[0].s[2] = DIY_Remote_Data[DIY_Remote_Status][13];
//		mapping_joints.mt6816[1].data[0].s[3] = DIY_Remote_Data[DIY_Remote_Status][14];
//		mapping_joints.mt6816[2].data[0].s[0] = DIY_Remote_Data[DIY_Remote_Status][15];
//		mapping_joints.mt6816[2].data[0].s[1] = DIY_Remote_Data[DIY_Remote_Status][16];
//		mapping_joints.mt6816[2].data[0].s[2] = DIY_Remote_Data[DIY_Remote_Status][17];
//		mapping_joints.mt6816[2].data[0].s[3] = DIY_Remote_Data[DIY_Remote_Status][18];
//		mapping_joints.mt6816[3].data[0].s[0] = DIY_Remote_Data[DIY_Remote_Status][19];
//		mapping_joints.mt6816[3].data[0].s[1] = DIY_Remote_Data[DIY_Remote_Status][20];
//		mapping_joints.mt6816[3].data[0].s[2] = DIY_Remote_Data[DIY_Remote_Status][21];
//		mapping_joints.mt6816[3].data[0].s[3] = DIY_Remote_Data[DIY_Remote_Status][22];
//		mapping_joints.mt6816[4].data[0].s[0] = DIY_Remote_Data[DIY_Remote_Status][23];
//		mapping_joints.mt6816[4].data[0].s[1] = DIY_Remote_Data[DIY_Remote_Status][24];
//		mapping_joints.mt6816[4].data[0].s[2] = DIY_Remote_Data[DIY_Remote_Status][25];
//		mapping_joints.mt6816[4].data[0].s[3] = DIY_Remote_Data[DIY_Remote_Status][26];
//		mapping_joints.mt6816[5].data[0].s[0] = DIY_Remote_Data[DIY_Remote_Status][27];
//		mapping_joints.mt6816[5].data[0].s[1] = DIY_Remote_Data[DIY_Remote_Status][28];
//		mapping_joints.mt6816[5].data[0].s[2] = DIY_Remote_Data[DIY_Remote_Status][29];
//		mapping_joints.mt6816[5].data[0].s[3] = DIY_Remote_Data[DIY_Remote_Status][30];
//		mapping_joints.Ref_Angle[0] = mapping_joints.mt6816[0].data[0].f_data*3.14159f/180.0f;
//		mapping_joints.Ref_Angle[1] = mapping_joints.mt6816[1].data[0].f_data*3.14159f/180.0f;
//		if(mapping_joints.mt6816[2].data[0].f_data*3.14159f/180.0f > 3.1415926f)
//		{
//			mapping_joints.Ref_Angle[2] = mapping_joints.mt6816[2].data[0].f_data*3.14159f/180.0f - 6.283f;
//		}
//		else
//		{
//			mapping_joints.Ref_Angle[2] = mapping_joints.mt6816[2].data[0].f_data*3.14159f/180.0f;
//		}
//		
//		mapping_joints.Ref_Angle[3] = mapping_joints.mt6816[3].data[0].f_data*3.14159f/180.0f;
//		mapping_joints.Ref_Angle[4] = mapping_joints.mt6816[4].data[0].f_data*3.14159f/180.0f;
//		mapping_joints.Ref_Angle[5] = mapping_joints.mt6816[5].data[0].f_data*3.14159f/180.0f;
//		mapping_joints.Ref_Angle[6] = mapping_joints.mt6816[6].data[0].f_data*3.14159f/180.0f;
//		
//		mapping_joints.Key = 0xFFFF & (DIY_Remote_Data[DIY_Remote_Status][31] | DIY_Remote_Data[DIY_Remote_Status][31] << 1 | DIY_Remote_Data[DIY_Remote_Status][32] << 2 | DIY_Remote_Data[DIY_Remote_Status][33] << 3 |
//		DIY_Remote_Data[DIY_Remote_Status][34] << 4 | DIY_Remote_Data[DIY_Remote_Status][35] << 5);
//		Data_RXflag = 0;//
//	}
//	else{
//		HAL_UART_Receive_IT(&huart10, &Data_Rxlans, 1);
//		Data_RXflag = 0;
//	}
//	if(Data_RXflag!= 5&&Data_RXflag!=6)
//	{
//		HAL_UART_Receive_IT(&huart10, &Data_Rxlans, 1);
//	}
//}

uint8_t crc8_calc;
uint16_t crc16_calc;
static int SBUS_TO_mt6816(uint8_t* rx_data, DIY_Rommte_StructDef* remote_data)
{
    if (rx_data[0] != 0xA5||rx_data[1] != 0x1E||rx_data[2] != 0x00) {
        return -1; // ֡ͷ
    }
    
    
    // 1.
    uint16_t data_length = (rx_data[2] << 8) | rx_data[1]; 
    uint16_t packet_length = data_length + 9; 
    
    
    if (packet_length > MAX_RX_BUFFER_SIZE) { 
        return -2; 
    }
    
    // 2. CRC8У
    crc8_calc = get_crc8_check_sum(rx_data, 4, 0xff); // У
    if (crc8_calc != rx_data[4]) {
        return -3; // CRC8У
    }
	if((rx_data[5]<<8|rx_data[6]) == 0x0302){
        return -3; // CRC8У
    }
	crc16_calc = get_crc16_check_sum(rx_data, 37, 0xffff);
	if((rx_data[37] |(uint16_t)rx_data[38]<<8)== crc16_calc)
	{
		// У
		mapping_joints.mt6816[0].data[0].s[0] = rx_data[7];
		mapping_joints.mt6816[0].data[0].s[1] = rx_data[8];
		mapping_joints.mt6816[0].data[0].s[2] = rx_data[9];
		mapping_joints.mt6816[0].data[0].s[3] = rx_data[10];
		mapping_joints.mt6816[1].data[0].s[0] = rx_data[11];
		mapping_joints.mt6816[1].data[0].s[1] = rx_data[12];
		mapping_joints.mt6816[1].data[0].s[2] = rx_data[13];
		mapping_joints.mt6816[1].data[0].s[3] = rx_data[14];
		mapping_joints.mt6816[2].data[0].s[0] = rx_data[15];
		mapping_joints.mt6816[2].data[0].s[1] = rx_data[16];
		mapping_joints.mt6816[2].data[0].s[2] = rx_data[17];
		mapping_joints.mt6816[2].data[0].s[3] = rx_data[18];
		mapping_joints.mt6816[3].data[0].s[0] = rx_data[19];
		mapping_joints.mt6816[3].data[0].s[1] = rx_data[20];
		mapping_joints.mt6816[3].data[0].s[2] = rx_data[21];
		mapping_joints.mt6816[3].data[0].s[3] = rx_data[22];
		mapping_joints.mt6816[4].data[0].s[0] = rx_data[23];
		mapping_joints.mt6816[4].data[0].s[1] = rx_data[24];
		mapping_joints.mt6816[4].data[0].s[2] = rx_data[25];
		mapping_joints.mt6816[4].data[0].s[3] = rx_data[26];
		mapping_joints.mt6816[5].data[0].s[0] = rx_data[27];
		mapping_joints.mt6816[5].data[0].s[1] = rx_data[28];
		mapping_joints.mt6816[5].data[0].s[2] = rx_data[29];
		mapping_joints.mt6816[5].data[0].s[3] = rx_data[30];
		mapping_joints.Ref_Angle[0] = mapping_joints.mt6816[0].data[0].f_data*3.14159f/180.0f;
		mapping_joints.Ref_Angle[1] = mapping_joints.mt6816[1].data[0].f_data*3.14159f/180.0f;
//		if(mapping_joints.mt6816[2].data[0].f_data*3.14159f/180.0f > 3.1415926f)
//		{
//			mapping_joints.Ref_Angle[2] = mapping_joints.mt6816[2].data[0].f_data*3.14159f/180.0f - 6.283f;
//		}
//		else
//		{
			mapping_joints.Ref_Angle[2] = mapping_joints.mt6816[2].data[0].f_data*3.14159f/180.0f;
//		}
		
		mapping_joints.Ref_Angle[3] = mapping_joints.mt6816[3].data[0].f_data*3.14159f/180.0f;
		mapping_joints.Ref_Angle[4] = mapping_joints.mt6816[4].data[0].f_data*3.14159f/180.0f;
		mapping_joints.Ref_Angle[5] = mapping_joints.mt6816[5].data[0].f_data*3.14159f/180.0f;
		mapping_joints.Ref_Angle[6] = mapping_joints.mt6816[6].data[0].f_data*3.14159f/180.0f;
		
		mapping_joints.Key = 0xFFFF & (rx_data[31] | rx_data[31] << 1 | rx_data[32] << 2 | rx_data[33] << 3 | rx_data[34] << 4 | rx_data[35] << 5);
		return 0; 
	}
	else
		return -4;// 16λCRCУ
}
